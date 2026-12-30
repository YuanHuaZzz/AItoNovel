/**
 * 纯本地离线「AI 味体检」分析引擎
 * 包含：智能章节切分、词库匹配与高亮区间消歧、句长方差与均匀度、段落均匀度、
 * 情绪/动作模板密度、叙述“摄像头感”风险段落识别、综合评分与 Markdown 报告生成
 */
(function (global) {
  function countEffectiveChars(text) {
    return (text || "").replace(/\s+/g, "").length;
  }

  /**
   * 清理 Markdown 格式标记（粗斜体 *** / 粗体 ** / 斜体 * / 引用 > / 分隔线 ---），保留 # 章节标题以便切章
   */
  function stripMarkdownFormatting(rawText) {
    const cleanInline = (s) =>
      s
        .replace(/\*\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*\*/g, "$1")
        .replace(/___([^\s_](?:[^_\n]*?[^\s_])?)___/g, "$1")
        .replace(/\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*/g, "$1")
        .replace(/__([^\s_](?:[^_\n]*?[^\s_])?)__/g, "$1")
        .replace(/\*([^\s*](?:[^*\n]*?[^\s*])?)\*/g, "$1")
        .replace(/~~(.+?)~~/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/\\([\\`*_{}\[\]()#+\-.!>~])/g, "$1");

    const lines = (rawText || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    const out = [];
    for (const ln of lines) {
      const s = ln.trim();
      if (/^[-*_]{3,}$/.test(s)) continue;
      const mHead = s.match(/^(#{1,3}\s+)(.+)$/);
      if (mHead) {
        out.push(mHead[1] + cleanInline(mHead[2]).trim());
        continue;
      }
      const noQuote = s.replace(/^(?:>\s*)+/, "");
      out.push(cleanInline(noQuote));
    }
    return out.join("\n").trim();
  }

  /**
   * 智能按章节切分（支持 第X章/节/回、序章/楔子/番外、Markdown # 标题）
   */
  function splitChapters(rawText) {
    const normalized = stripMarkdownFormatting(rawText);
    if (!normalized) return [];

    const lines = normalized.split("\n");
    const chapterHeadingRe =
      /^(?:#{1,3}\s+.+|[【\[（(]?\s*(?:第\s*[零一二三四五六七八九十百千万两0-9０-９]{1,8}\s*[章节回卷集部]|[序楔引尾]章|楔子|引子|尾声|番外(?:\s*[零一二三四五六七八九十0-9]+)?|Chapter\s*\d+)\s*[】\]）)]?(?:[\s：:·\-—._、].*)?)$/i;

    const chapters = [];
    let currentTitle = null;
    let currentLines = [];

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (trimmed.length > 0 && trimmed.length <= 48 && chapterHeadingRe.test(trimmed)) {
        if (currentTitle !== null || currentLines.some((l) => l.trim().length > 0)) {
          const content = currentLines.join("\n").trim();
          if (content.length > 0 || currentTitle !== null) {
            chapters.push({
              index: chapters.length,
              title: currentTitle || "卷首 / 前言",
              content: content
            });
          }
        }
        currentTitle = trimmed.replace(/^#{1,3}\s+/, "");
        currentLines = [];
      } else {
        currentLines.push(lines[i]);
      }
    }

    const tail = currentLines.join("\n").trim();
    if (currentTitle !== null || tail.length > 0) {
      chapters.push({
        index: chapters.length,
        title: currentTitle || "卷首 / 前言",
        content: tail
      });
    }

    let result = chapters.map((ch, idx) => ({
      ...ch,
      index: idx,
      charCount: countEffectiveChars(ch.content)
    }));

    // 过滤文档顶部的非正文章节头/元信息块（如「正文·第 1—10 章（v9）」「大纲/设定/定稿说明」等短前言）
    const singleChapRe =
      /^(?:第\s*[零一二三四五六七八九十百千万两0-9]{1,8}\s*[章节回集](?!\s*[-—–~至到])|[序楔引尾]章|楔子|引子|尾声|番外|Chapter\s+\d+)/i;
    const bundleMetaTitleRe =
      /(?:正文[·•\s\-—]|第\s*[零一二三四五六七八九十百千万两0-9]+\s*[-—–~至到]\s*[零一二三四五六七八九十百千万两0-9]+|大纲|设定|目录|简介|定稿|\bv\d+)/i;

    while (result.length >= 2) {
      const first = result[0];
      const isShortPreface = first.charCount < 450;
      const isRealSingleChapter =
        singleChapRe.test(first.title.trim()) && !bundleMetaTitleRe.test(first.title.trim());
      const looksLikeMeta =
        first.title === "卷首 / 前言" ||
        bundleMetaTitleRe.test(first.title) ||
        first.charCount === 0 ||
        (!isRealSingleChapter && isShortPreface);
      if (looksLikeMeta && isShortPreface) {
        result.shift();
      } else {
        break;
      }
    }

    if (result.length === 1 && result[0].title === "卷首 / 前言") {
      result[0].title = "全文（未检测到章节标题）";
    }

    return result.map((ch, idx) => ({ ...ch, index: idx }));
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function calcStats(values) {
    if (!values.length) {
      return { count: 0, mean: 0, variance: 0, stdDev: 0, cv: 0, min: 0, max: 0 };
    }
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / values.length;
    const stdDev = Math.sqrt(variance);
    const cv = mean > 0 ? stdDev / mean : 0;
    return {
      count: values.length,
      mean,
      variance,
      stdDev,
      cv,
      min: Math.min(...values),
      max: Math.max(...values)
    };
  }

  /**
   * 评估段落的「句式与描写层 AI 病征」（超越词库/标点：抓碎句干打、长难句、精致对仗总结、抽象描写、简历式群像点名）
   */
  function evaluateStyleIssues(paraText, prevParaText, nextParaText) {
    const clean = paraText.trim();
    const len = countEffectiveChars(clean);
    const issues = [];
    if (len < 4) return issues;

    const isDialogue = /^[“"「『【]/.test(clean);
    const rawSents = clean
      .split(/[。！？!?…]+/)
      .map((s) => s.trim())
      .filter((s) => countEffectiveChars(s) >= 2);

    // 1. 长难句 / 翻译腔绕口长句（单句 >= 50 字，或 >= 40 字且逗号 >= 4 / “的” >= 3）
    for (const s of rawSents) {
      const slen = countEffectiveChars(s);
      const commas = (s.match(/[，,、]/g) || []).length;
      const deCount = (s.match(/的/g) || []).length;
      if (slen >= 52 || (slen >= 40 && (commas >= 4 || deCount >= 3))) {
        issues.push({
          type: "long_complex",
          label: "长难句/翻译腔",
          detail: `出现 ${slen} 字长句（${commas} 个逗号 / ${deCount} 个“的”），建议按动作先后拆成 2~3 个短句`
        });
        break;
      }
    }

    // 2. 孤立碎句干打 / 莫名断句（非对话 3~13 字单独成段，且前后也是短段；或段内连续 3+ 极短句 <=11 字）
    const prevLen = countEffectiveChars(prevParaText || "");
    const nextLen = countEffectiveChars(nextParaText || "");
    if (!isDialogue && len >= 4 && len <= 14 && /[。]$/.test(clean) && (prevLen <= 24 || nextLen <= 24)) {
      issues.push({
        type: "choppy_short",
        label: "碎句干打/孤立断句",
        detail: `仅 ${len} 字的孤立叙述短句（易显 AI 碎碎念或强行装逼停顿），建议合并进前后段并补足动作余波`
      });
    } else if (!isDialogue && rawSents.length >= 3) {
      const shortCount = rawSents.filter((s) => countEffectiveChars(s) <= 11).length;
      if (shortCount >= 3 && shortCount / rawSents.length >= 0.75) {
        issues.push({
          type: "choppy_short",
          label: "高频碎句连发",
          detail: `段内 ${rawSents.length} 句中有 ${shortCount} 句 ≤11 字，节奏过碎像机器吐字，建议合并补足因果与细节`
        });
      }
    }

    // 3. 精致对仗 / 警句总结 / 排比装腔
    if (
      /多一分[^。！？\n]{1,10}[，,]少一分/.test(clean) ||
      /越[^。！？\n]{1,10}[，,]越/.test(clean) ||
      /(?:^|[。！？\n])(?:那不是|至少[^，,。]{1,8}[，,]没有|这(?:不是|才是|就是)[^。！？\n]{2,14}[。])/.test(clean)
    ) {
      issues.push({
        type: "parallel_aphorism",
        label: "精致对仗/警句总结",
        detail: "大模型偏爱用工整对称句或孤立警句收束段落，建议改为具体动作、神态或未说出口的潜台词"
      });
    }

    // 4. 简历式群像点名描写（单段用分号密集罗列 3 个以上人物外貌/动作标签）
    const semis = (clean.match(/；/g) || []).length;
    if (!isDialogue && semis >= 2 && len >= 45) {
      issues.push({
        type: "resume_list",
        label: "简历式排比/点名描写",
        detail: `单段含 ${semis} 个分号密集罗列人物或场景标签（典型 AI 大纲扩写感），建议拆散到各自台词和互动中自然带出`
      });
    }

    // 5. 抽象概念描写 / 说明书式解说（非对话长段密集出现抽象氛围/心理概念词）
    if (!isDialogue && len >= 48) {
      const absHits =
        clean.match(
          /气息|氛围|情绪|压迫感|危机感|宿命|意味|复杂|莫名|某种|仿佛|似乎|显然|意识到|感受到|内心深处|弥漫|交织|伪善|罪意/g
        ) || [];
      if (absHits.length >= 2) {
        issues.push({
          type: "abstract_desc",
          label: "抽象概念描写",
          detail: `集中使用抽象概念词（${[...new Set(absHits)].slice(0, 4).join("、")}）直接“告知”读者，建议改为具体感官与物理动作白描`
        });
      }
    }

    // 6. 步进式微动作链 / 多定语道具特写（实测极易触发机审高危标红）
    if (!isDialogue && len >= 38) {
      const hasMultiModProp = /一(?:张|只|枚|把|本|个)[^，。！？\n]{5,14}的[^，。！？\n]{2,8}的[^，。！？\n]{1,6}/.test(clean);
      const hasStepChoreo =
        /先是[^。！？\n]{2,20}[，,]随后/.test(clean) ||
        /(?:伸手|扯出|掏出|放进|数出|装进|压在|抽出|横起|震得|弹开|崩成)/.test(clean) &&
          (clean.match(/(?:伸手|扯出|掏出|放进|数出|装进|压在|抽出|横起|震得|弹开|崩成|顺手|紧接着|随后)/g) || []).length >= 3;
      if (hasMultiModProp || hasStepChoreo) {
        issues.push({
          type: "step_choreography",
          label: "步进式微动作/道具特写",
          detail: "单段连续堆砌步进式微动作或多重定语道具特写（实测最易触发 AI 机审标红），建议跳过机械步骤，用结果与对话推进"
        });
      }
    }

    // 7. 短剧分镜切场 / 人物名片断句 / 冒号播报体
    if (
      !isDialogue &&
      (/(?:^|[。！？\n])[\u4e00-\u9fa5]{2,4}[。][\u4e00-\u9fa5]{3,12}[。]$/.test(clean) ||
        /(?:画面|镜头)(?:切到|一转|拉近)|次日(?:上午|下午|清晨)[零一二三四五六七八九十0-9]{1,3}点/.test(clean) ||
        /(?:手机|屏幕|红墨|弹幕|门牌)[^。！？\n]{0,6}[：:](?!“|")/.test(clean))
    ) {
      issues.push({
        type: "script_card",
        label: "短剧分镜/名片播报体",
        detail: "出现短剧式分镜切场、人物名片断句或冒号播报体，建议改为自然流畅的网文顺叙"
      });
    }

    return issues;
  }

  /**
   * 评估段落“摄像头感”风险
   * 摄像头感特征：机械第三人称流水账、密集外部观察连接词、上帝视角情绪总结、主角缺乏主观能动性与对话呼吸感
   */
  function evaluateCameraParagraph(paraText) {
    const clean = paraText.trim();
    const len = countEffectiveChars(clean);
    if (len < 36) {
      return { score: 0, level: "none", reasons: [] };
    }

    const reasons = [];
    let score = 0;

    // 1. 机械外部观察/报幕词
    const observerMatches =
      clean.match(
        /只见|可以看到|清晰地看到|一旁的|与此同时|此时此刻|紧接着|随后|随即|片刻后|片刻之后|下一秒|下一刻|只听|周围的人|众人纷纷|这一幕|画面中|远远望去|放眼望去/g
      ) || [];
    if (observerMatches.length >= 2) {
      score += Math.min(42, observerMatches.length * 16);
      reasons.push(`密集出现外部报幕/衔接词（${[...new Set(observerMatches)].slice(0, 4).join("、")}）`);
    } else if (observerMatches.length === 1 && len >= 60) {
      score += 12;
    }

    // 2. 上帝视角解释/总结（告诉读者而非展示）
    const tellerMatches =
      clean.match(
        /显然|不得不说|仿佛在诉说|让人感到|令人感到|他感到|她感到|他觉得|她觉得|他意识到|她意识到|心中涌起|内心充满了|这意味着|由此可见|毫不意外的是/g
      ) || [];
    if (tellerMatches.length >= 1) {
      score += Math.min(36, tellerMatches.length * 18);
      reasons.push(`上帝视角直接解说情绪/结论（${[...new Set(tellerMatches)].slice(0, 3).join("、")}）`);
    }

    // 3. 长段无对话 + 高频第三人称代词机械推进（“他……他……他……”）
    const hasDialogue = /[“"「『]/.test(clean);
    const thirdPronouns = (clean.match(/[他她它]/g) || []).length;
    const pronounDensity = (thirdPronouns / len) * 100;
    if (!hasDialogue && len >= 85 && pronounDensity >= 4.2) {
      score += 24;
      reasons.push(`长段无对话且第三人称代词高频重复（每百字 ${pronounDensity.toFixed(1)} 次），易显“旁观记录仪”感`);
    }

    // 4. 动作流水账：同一段落出现多个机械动作连接结构
    const mechanicalChain =
      clean.match(/(?:缓缓|微微|稳稳|悄然|骤然|下意识地?|不由得)[\u4e00-\u9fa5]{1,4}/g) || [];
    if (mechanicalChain.length >= 2) {
      score += Math.min(28, mechanicalChain.length * 12);
      reasons.push(`高频 AI 修饰动作链（${mechanicalChain.slice(0, 3).join("、")}）`);
    }

    // 5. 连续句首重复同一第三人称主语（“他……他……他……”）
    const rawSents = clean
      .split(/[。！？!?…]+/)
      .map((s) => s.trim())
      .filter((s) => countEffectiveChars(s) >= 4);
    let sameSubjectStreak = 0;
    let maxSubjStreak = 0;
    let prevSubj = "";
    for (const s of rawSents) {
      const m = s.match(/^(他|她|它)/);
      const subj = m ? m[1] : "";
      if (subj && subj === prevSubj) {
        sameSubjectStreak++;
        if (sameSubjectStreak > maxSubjStreak) maxSubjStreak = sameSubjectStreak;
      } else {
        sameSubjectStreak = subj ? 1 : 0;
        prevSubj = subj;
      }
    }
    if (maxSubjStreak >= 3) {
      score += 20;
      reasons.push(`连续 ${maxSubjStreak} 句以同一人称代词开头，建议穿插时间/物件/结果起笔`);
    }

    // 6. 段落过长且句式均质无呼吸感
    const sents = rawSents.map((s) => countEffectiveChars(s));
    if (!hasDialogue && sents.length >= 4) {
      const sStat = calcStats(sents);
      if (sStat.cv < 0.28 && sStat.mean >= 15) {
        score += 18;
        reasons.push(`段内句长高度均匀（均值 ${sStat.mean.toFixed(1)} 字，离散系数 ${sStat.cv.toFixed(2)}），缺少镜头起伏`);
      }
    }

    score = Math.min(100, Math.round(score));
    let level = "none";
    if (score >= 55) level = "high";
    else if (score >= 34) level = "medium";

    return { score, level, reasons };
  }

  /**
   * 在一段文本中查找所有词库命中并消除区间重叠（优先保留更长或权重更高的命中）
   */
  function matchLexiconInText(text, activeLexicon) {
    const rawHits = [];

    for (const entry of activeLexicon) {
      let regex;
      try {
        if (entry.isRegex) {
          regex = new RegExp(entry.pattern || entry.term, "g");
        } else {
          regex = new RegExp(escapeRegExp(entry.term), "g");
        }
      } catch (_) {
        continue;
      }

      let m;
      while ((m = regex.exec(text)) !== null) {
        if (m[0].length === 0) {
          regex.lastIndex++;
          continue;
        }
        rawHits.push({
          start: m.index,
          end: m.index + m[0].length,
          matchedText: m[0],
          term: entry.term,
          id: entry.id,
          category: entry.category,
          weight: entry.weight || 1.5,
          note: entry.note || ""
        });
      }
    }

    // 按起始位置升序，同起点按长度降序、权重降序
    rawHits.sort((a, b) => {
      if (a.start !== b.start) return a.start - b.start;
      const lenDiff = b.end - b.start - (a.end - a.start);
      if (lenDiff !== 0) return lenDiff;
      return b.weight - a.weight;
    });

    // 贪心去重重叠区间
    const resolved = [];
    let lastEnd = -1;
    for (const hit of rawHits) {
      if (hit.start >= lastEnd) {
        resolved.push(hit);
        lastEnd = hit.end;
      }
    }
    return resolved;
  }

  /**
   * 执行完整离线体检
   */
  function analyzeText(text, activeLexicon) {
    const normalized = (text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
    const totalChars = countEffectiveChars(normalized);

    if (!normalized || totalChars === 0) {
      return null;
    }

    const rawParagraphs = normalized
      .split(/\n+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    // 1. 段落级分析（词库命中 + 摄像头感风险）
    const paragraphs = [];
    const allHits = [];
    const categoryCounts = {
      cliche_word: 0,
      body_scene: 0,
      ai_pattern: 0,
      emotion_template: 0
    };
    const termFreq = new Map();
    let weightedHitSum = 0;

    rawParagraphs.forEach((pText, idx) => {
      const hits = matchLexiconInText(pText, activeLexicon);
      const camera = evaluateCameraParagraph(pText);
      const styleIssues = evaluateStyleIssues(
        pText,
        idx > 0 ? rawParagraphs[idx - 1] : "",
        idx + 1 < rawParagraphs.length ? rawParagraphs[idx + 1] : ""
      );

      for (const h of hits) {
        allHits.push({ ...h, paragraphIndex: idx });
        categoryCounts[h.category] = (categoryCounts[h.category] || 0) + 1;
        weightedHitSum += h.weight;

        const key = `${h.category}::${h.term}`;
        const prev = termFreq.get(key) || {
          term: h.term,
          category: h.category,
          count: 0,
          weight: h.weight,
          note: h.note,
          samples: new Set()
        };
        prev.count += 1;
        if (prev.samples.size < 3) prev.samples.add(h.matchedText);
        termFreq.set(key, prev);
      }

      paragraphs.push({
        index: idx,
        text: pText,
        charCount: countEffectiveChars(pText),
        hits,
        camera,
        styleIssues
      });
    });

    // 统计句式/描写级病征汇总
    const styleIssueCounts = {
      long_complex: 0,
      choppy_short: 0,
      parallel_aphorism: 0,
      resume_list: 0,
      abstract_desc: 0,
      step_choreography: 0,
      script_card: 0
    };
    paragraphs.forEach((p) => {
      (p.styleIssues || []).forEach((iss) => {
        styleIssueCounts[iss.type] = (styleIssueCounts[iss.type] || 0) + 1;
      });
    });

    // 2. 句长方差与均匀度分析
    const sentenceLengths = [];
    for (const p of paragraphs) {
      const parts = p.text
        .split(/[。！？!?…]+/)
        .map((s) => countEffectiveChars(s))
        .filter((n) => n >= 2);
      sentenceLengths.push(...parts);
    }
    const sentenceStats = calcStats(sentenceLengths);

    // 统计连续“中等豆腐块句长”（14~38字）最长连击与占比
    let uniformSentCount = 0;
    let maxUniformStreak = 0;
    let curStreak = 0;
    for (const len of sentenceLengths) {
      const nearMean =
        sentenceStats.mean > 0 && Math.abs(len - sentenceStats.mean) <= Math.max(5, sentenceStats.mean * 0.28);
      if (nearMean) uniformSentCount++;
      if (len >= 14 && len <= 38) {
        curStreak++;
        if (curStreak > maxUniformStreak) maxUniformStreak = curStreak;
      } else {
        curStreak = 0;
      }
    }
    const uniformSentRatio = sentenceLengths.length ? uniformSentCount / sentenceLengths.length : 0;

    // 句长均匀度 / 碎句干打风险分：
    // 人类网文 CV 通常在 0.55~0.85+，均值 20~29 字；
    // 两种典型 AI 病征：1) 豆腐块均质句长 (CV过低)  2) 老版 DeepSeek 碎句干打/莫名断句 (均值 < 17.5 字或极短句 <=10 字占比过高)
    const veryShortSentRatio = sentenceLengths.length
      ? sentenceLengths.filter((l) => l <= 10).length / sentenceLengths.length
      : 0;
    const semicolonDensity = (normalized.match(/；/g) || []).length * (totalChars > 0 ? 1000 / totalChars : 0);

    let sentenceRisk = 0;
    if (sentenceLengths.length >= 6) {
      const cvPenalty = Math.max(0, Math.min(1, (0.62 - sentenceStats.cv) / 0.40)) * 52;
      const ratioPenalty = Math.max(0, Math.min(1, (uniformSentRatio - 0.38) / 0.40)) * 16;
      const streakPenalty = maxUniformStreak >= 6 ? Math.min(10, (maxUniformStreak - 5) * 2.5) : 0;
      const choppyMeanPenalty = sentenceStats.mean < 18.5 ? Math.min(60, (18.5 - sentenceStats.mean) * 13.5) : 0;
      const choppyRatioPenalty = veryShortSentRatio > 0.34 ? Math.min(42, (veryShortSentRatio - 0.34) * 180) : 0;
      const semiPenalty = semicolonDensity > 1.0 ? Math.min(20, (semicolonDensity - 1.0) * 6) : 0;
      sentenceRisk = Math.round(
        Math.min(100, cvPenalty + ratioPenalty + streakPenalty + choppyMeanPenalty + choppyRatioPenalty + semiPenalty)
      );
    }

    // 3. 段落长度均匀度分析（仅对“长豆腐块均匀段 mean >= 48”加惩罚，不误伤番茄/起点 25~42 字短段！）
    const paraLengths = paragraphs.map((p) => p.charCount).filter((n) => n >= 8);
    const paraStats = calcStats(paraLengths);
    let paragraphRisk = 0;
    if (paraLengths.length >= 4 && paraStats.mean >= 46) {
      const pCvPenalty = Math.max(0, Math.min(1, (0.68 - paraStats.cv) / 0.42)) * 68;
      const tofuBlocks = paraLengths.filter((l) => l >= 55 && l <= 160).length / paraLengths.length;
      const tofuPenalty = Math.max(0, Math.min(1, (tofuBlocks - 0.35) / 0.45)) * 32;
      paragraphRisk = Math.round(Math.min(100, pCvPenalty + tofuPenalty));
    }

    // 4. 词库密度分（每千字加权命中，校准后不误伤偶尔用1-2个普通词的爆款人写章）
    const per1kFactor = totalChars > 0 ? 1000 / totalChars : 0;
    const totalHitDensity = allHits.length * per1kFactor;
    const weightedDensity = weightedHitSum * per1kFactor;
    const lexiconRisk = Math.round(Math.min(100, (weightedDensity / 22) * 100));

    // 5. 情绪/动作模板密度分（每千字 6.5+ 模板命中为极高风险）
    const templateHits = categoryCounts.emotion_template + categoryCounts.body_scene;
    const templateDensity = templateHits * per1kFactor;
    const templateRisk = Math.round(Math.min(100, (templateDensity / 6.5) * 100));

    // 6. 叙述“摄像头感”风险分
    const cameraRiskParas = paragraphs.filter((p) => p.camera.level !== "none");
    const highCameraParas = paragraphs.filter((p) => p.camera.level === "high");
    const cameraRatio = paragraphs.length ? cameraRiskParas.length / paragraphs.length : 0;
    const avgTopCamera =
      cameraRiskParas.length > 0
        ? cameraRiskParas.reduce((acc, p) => acc + p.camera.score, 0) / cameraRiskParas.length
        : 0;
    const cameraRisk = Math.round(
      Math.min(100, cameraRatio * 130 + (highCameraParas.length / Math.max(1, paragraphs.length)) * 55 + avgTopCamera * 0.25)
    );

    // 7. 实测训练统计模型推断（起点/番茄/七猫人写 vs DeepSeek/Gemini 实测）
    let trainedModelResult = null;
    if (global.AItoNovelTrainedModel) {
      const tm = global.AItoNovelTrainedModel;
      const k1k = totalChars > 0 ? 1000 / totalChars : 0;
      const colloquialRe = /[啊呢吧嘛呗啥咋嘿哎哟哦卧槽靠屁滚玩意儿]/g;
      const aiConnRe =
        /不是[^。！？!?\n]{1,26}而是|(?:不是|不在)[^。！？!?\n]{1,18}[，,](?:是|在)|与其说[^。！？!?\n]{1,26}不如说|没有[^。！？!?\n]{1,20}[，,]只是|不仅[^。！？!?\n]{1,24}(?:更是?|而且|就连)|紧接着|与此同时|此时此刻|值得一提的是|归根结底|说到底|不可否认|毫无疑问|毋庸置疑|某种意义上|本质上|不言而喻|从这一刻起|；/g;
      const aiClicheRe =
        /稳稳|骤然|陡然|微不可察|不由得|禁不住|下意识|悄然|悄无声息|不着痕迹|意味深长|恰到好处|瞳孔骤缩|瞳孔微缩|空气仿佛凝固|空间仿佛凝固|倒吸一口凉气|喉结滚动|嘴角微微上扬|嘴角勾起|一抹浅笑|一丝苦笑|眼底闪过|眸光一闪|心头一震|心中一凛|心猛地一沉|死一般的寂静|死寂|令人窒息|五味杂陈|百感交集|难以言喻|眼神复杂|命运的齿轮|深邃|交织|弥漫|波澜|涟漪|无声|一抹|一丝|某种|莫名|饶有兴趣|一字一顿|不动声色/g;
      const emoTplRe =
        /(?:闪过|掠过|泛起|流露出|带着|夹杂着|浮现出?)(?:一丝|一抹|几分|些许)[\u4e00-\u9fa5]{1,5}|(?:空气中?|四周|周遭|气氛)(?:仿佛|似乎|瞬间|骤然)?(?:弥漫着|充斥着|陷入了?|变得)[\u4e00-\u9fa5]{2,8}|(?:目光|视线)(?:缓缓|稳稳|静静|微微|再次)?落在|(?:感到|觉得|意识到)(?:一阵|一股|一种|莫名的?)[\u4e00-\u9fa5]{2,6}/g;
      const dlgRe = /(?:[“「『][^”」』\n]{1,220}[”」』]|"[^"\n]{2,220}")/g;

      const allParaLens = paragraphs.map((p) => p.charCount).filter((n) => n >= 2);
      const pMeanAll = allParaLens.length
        ? allParaLens.reduce((a, b) => a + b, 0) / allParaLens.length
        : 0;
      const shortParaRatio = allParaLens.length
        ? (allParaLens.filter((n) => n <= 35).length / allParaLens.length) * 100
        : 0;
      const exclamQuest = (normalized.match(/[！!？?]/g) || []).length;
      // 仅统计句中解释型破折号，避免把“叮咚——”拟声词算入 AI 破折号
      const emdash = (normalized.match(/[\u4e00-\u9fa5]——[\u4e00-\u9fa5“「『【]/g) || []).length;
      let dlgChars = 0;
      let dm;
      while ((dm = dlgRe.exec(normalized)) !== null) {
        dlgChars += countEffectiveChars(dm[0]);
      }

      const featVals = {
        para_mean: pMeanAll,
        sent_mean: sentenceStats.mean,
        short_para_ratio: shortParaRatio,
        emdash_per1k: emdash * k1k,
        exclam_quest_per1k: exclamQuest * k1k,
        colloquial_per1k: (normalized.match(colloquialRe) || []).length * k1k,
        dialogue_ratio: totalChars > 0 ? (dlgChars / totalChars) * 100 : 0,
        ai_connective_per1k: (normalized.match(aiConnRe) || []).length * k1k,
        ai_cliche_per1k: (normalized.match(aiClicheRe) || []).length * k1k,
        emotion_tpl_per1k: (normalized.match(emoTplRe) || []).length * k1k
      };

      let prob = 0.25;
      let comparisons = [];

      if (tm.modelType === "one_class_human_distribution" && tm.humanStats) {
        // 零泄漏单侧/双向人类大样本分位数偏离度模型
        let totalW = 0;
        let signedZSum = 0;
        // 如果文本属于“极端碎句干打”（均句长 < 17.5 且 ≤10字极短句占比 >= 38%），
        // 它的“短段”是一句一行造成的假象，不能给 para_mean / short_para_ratio 反向“人写加分”！
        const isChoppyFragmentStyle = sentenceStats.mean < 17.5 && veryShortSentRatio >= 0.38;

        comparisons = tm.features.map((spec) => {
          const val = featVals[spec.key] || 0;
          const st = tm.humanStats[spec.key];
          const center = st.p50 === 0 ? st.mean : st.p50;
          const minScale = spec.unit === "/千字" ? 0.65 : 0.25;
          const scale = Math.max(st.std, (st.p75 - st.p25) / 1.349, minScale);
          const rawZ = (val - center) / scale;
          let dirZ;
          let leansAI;
          if (spec.key === "sent_mean") {
            if (val < st.p25) {
              dirZ = ((st.p25 - val) / Math.max(2.5, st.p50 - st.p25)) * 2.2;
              leansAI = true;
            } else if (val > st.p75) {
              dirZ = (val - st.p75) / Math.max(5.0, st.p75 - st.p50);
              leansAI = true;
            } else {
              dirZ = -0.35;
              leansAI = false;
            }
          } else {
            dirZ = spec.aiHigher ? rawZ : -rawZ;
            leansAI = spec.aiHigher ? val > Math.max(st.p75, st.mean) : val < Math.min(st.p25, st.mean);
            if (isChoppyFragmentStyle && (spec.key === "para_mean" || spec.key === "short_para_ratio") && dirZ < 0) {
              dirZ = 0;
            }
          }
          const clipped = Math.max(-2.0, Math.min(4.5, dirZ));
          signedZSum += spec.weight * clipped;
          totalW += spec.weight;
          return {
            ...spec,
            value: val,
            humanBench: st.p50,
            humanP25: st.p25,
            humanP75: st.p75,
            leansAI,
            zScore: Number(dirZ.toFixed(2))
          };
        });
        // 若存在极高比例的 ≤10 字碎句干打，追加专项偏离度惩罚
        if (veryShortSentRatio >= 0.38) {
          signedZSum += 1.4 * Math.min(3.5, (veryShortSentRatio - 0.32) * 14);
          totalW += 1.4;
        }
        const avgZ = signedZSum / Math.max(1e-6, totalW);
        const logit = 2.0 * (avgZ - 0.62);
        prob = logit >= 0 ? 1 / (1 + Math.exp(-logit)) : Math.exp(logit) / (1 + Math.exp(logit));
      } else if (Array.isArray(tm.weights)) {
        // 兼容旧版逻辑回归权重格式
        let z = tm.bias || 0;
        comparisons = tm.features.map((spec, idx) => {
          const val = featVals[spec.key] || 0;
          const stdVal = (val - tm.means[idx]) / (tm.stds[idx] || 1);
          const contrib = tm.weights[idx] * stdVal;
          z += contrib;
          const hBench = tm.humanBenchmarks[spec.key];
          const aBench = tm.aiBenchmarks ? tm.aiBenchmarks[spec.key] : hBench;
          const mid = (hBench + aBench) / 2;
          const leansAI = spec.aiHigher ? val > mid : val < mid;
          return { ...spec, value: val, humanBench: hBench, humanP25: hBench, humanP75: aBench, leansAI, zScore: 0 };
        });
        prob = z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
      }

      trainedModelResult = {
        meta: tm.meta,
        probability: Math.round(prob * 100),
        comparisons,
        featVals
      };
    }

    // 8. 综合 AI 味评分（融合离线规则五维 + 140本人类基准模型 + 短板木桶效应防止单一重度AI病征被平均稀释）
    const heuristicScore =
      lexiconRisk * 0.34 +
      templateRisk * 0.22 +
      sentenceRisk * 0.16 +
      paragraphRisk * 0.12 +
      cameraRisk * 0.16;
    const dimScoresDesc = [lexiconRisk, templateRisk, sentenceRisk, paragraphRisk, cameraRisk].sort((a, b) => b - a);
    // 重度碎句干打（如老版 DeepSeek：均句长 <= 16 且极短句 >= 42%）直接给重度风险托底
    const severeChoppyFloor =
      sentenceStats.mean < 16.5 && veryShortSentRatio >= 0.40 ? Math.min(82, Math.round(sentenceRisk * 0.82)) : 0;
    const dualHitFloor =
      dimScoresDesc[0] >= 55 && dimScoresDesc[1] >= 48
        ? Math.min(76, dimScoresDesc[0] * 0.58 + dimScoresDesc[1] * 0.42)
        : 0;
    const baseCombined = trainedModelResult
      ? heuristicScore * 0.65 + trainedModelResult.probability * 0.35
      : heuristicScore;
    const overallScore = Math.round(Math.min(100, Math.max(baseCombined, dualHitFloor, severeChoppyFloor)));

    let verdict = { label: "活人感很强", level: "low", color: "#16a34a", summary: "词汇自然、节奏错落，AI 痕迹很低。" };
    if (overallScore >= 70) {
      verdict = {
        label: "重度 AI 味警告",
        level: "high",
        color: "#dc2626",
        summary: "高频套话、模板句式与机械叙事高度集中，老书虫一眼就能看出浓重机翻/AI 味，建议重点洗稿。"
      };
    } else if (overallScore >= 48) {
      verdict = {
        label: "中度 AI 味偏重",
        level: "medium",
        color: "#ea580c",
        summary: "存在明显的 AI 口癖或节奏均质化问题，容易削弱网文爽感与代入感，建议按高亮定位逐段去味。"
      };
    } else if (overallScore >= 26) {
      verdict = {
        label: "轻度 AI 痕迹",
        level: "mild",
        color: "#ca8a04",
        summary: "整体可读，但局部夹杂套话或平滑段落，微调几个高频词和长短句节奏会更鲜活。"
      };
    }

    // 8. Top 命中词表
    const topTerms = Array.from(termFreq.values())
      .map((item) => ({ ...item, samples: Array.from(item.samples) }))
      .sort((a, b) => b.count * b.weight - a.count * a.weight)
      .slice(0, 20);

    // 9. 自动生成可操作建议
    const suggestions = [];
    if (lexiconRisk >= 45) {
      const sampleWords = topTerms
        .slice(0, 5)
        .map((t) => `「${t.term}」(${t.count}次)`)
        .join("、");
      suggestions.push(`高频口癖超标（每千字 ${totalHitDensity.toFixed(1)} 次）：优先删改 ${sampleWords}，用更接地气的动词与白描替代。`);
    }
    if (templateRisk >= 45) {
      suggestions.push(
        `情绪/动作模板偏密（每千字 ${templateDensity.toFixed(1)} 次）：避免用“瞳孔骤缩/闪过一丝/空气凝固”直接贴标签，改为角色当下独有的生理反应或对话潜台词。`
      );
    }
    if (sentenceStats.mean < 18.0 || veryShortSentRatio > 0.36) {
      suggestions.push(
        `检测到明显“碎句干打 / 莫名断句”（平均句长仅 ${sentenceStats.mean.toFixed(1)} 字，≤10 字极短句占 ${(veryShortSentRatio * 100).toFixed(0)}%，低于番茄/起点常态 20~29 字）：这是 AI 写网文的典型毛病，建议把孤立短句合并补足动作细节与因果连贯。`
      );
    } else if (sentenceRisk >= 45) {
      suggestions.push(
        `句长偏均匀（平均 ${sentenceStats.mean.toFixed(1)} 字，离散系数 CV=${sentenceStats.cv.toFixed(2)}）：动作冲突处多切 3~8 字短句提速，铺垫处再用长句，打破“豆腐块”阅读疲劳。`
      );
    }
    if (semicolonDensity > 1.5) {
      suggestions.push(
        `正文分号「；」偏多（${semicolonDensity.toFixed(1)} 次/千字）：人类网文极少高频用分号做工整对偶，建议改用逗号或自然断句。`
      );
    }
    if (paragraphRisk >= 45) {
      suggestions.push(
        `段落长度过于规整（平均 ${paraStats.mean.toFixed(0)} 字，CV=${paraStats.cv.toFixed(2)}）：网文移动端阅读需要“短段+金句单行成段+对话穿插”，建议拆碎 100 字以上的匀速说明段。`
      );
    }
    if (cameraRisk >= 35) {
      suggestions.push(
        `检测到 ${cameraRiskParas.length} 处“摄像头感”风险段落（其中高风险 ${highCameraParas.length} 处）：减少“只见/与此同时/他感到”式旁观报幕，把叙事贴紧主角的主观欲望、感官与实时判断。`
      );
    }
    if (trainedModelResult) {
      const fv = trainedModelResult.featVals;
      if (fv.para_mean >= 52) {
        suggestions.push(
          `段长偏“豆腐块”：当前平均 ${fv.para_mean.toFixed(1)} 字/段（起点/番茄/七猫热门人写均值仅 ${trainedModelResult.comparisons[0].humanBench} 字/段），建议拆短段落提升移动端翻页呼吸感。`
        );
      }
      if (fv.emdash_per1k >= 1.2) {
        suggestions.push(
          `破折号「——」偏多（${fv.emdash_per1k.toFixed(2)} 次/千字，人类爆款均值仅 0.48 次/千字）：这是 AI 极高频结构指纹，建议改为逗号、句号或直接用动作断句。`
        );
      }
      if (fv.exclam_quest_per1k <= 3.0 && fv.colloquial_per1k <= 3.8) {
        suggestions.push(
          `情绪与口语烟火气偏淡（感叹/疑问 ${fv.exclam_quest_per1k.toFixed(1)}/千字、口语词 ${fv.colloquial_per1k.toFixed(1)}/千字，远低于起点/番茄/七猫人写均值）：可适当增加角色直接交锋与口语化台词。`
        );
      }
    }
    if (styleIssueCounts.long_complex >= 2) {
      suggestions.push(
        `检测到 ${styleIssueCounts.long_complex} 处「长难句 / 翻译腔绕口长句」（单句 ≥52 字或逗号/定语过密）：建议按动作先后拆成 2~3 个自然短句，提升网文阅读顺滑度。`
      );
    }
    if (styleIssueCounts.choppy_short >= 3 && !(sentenceStats.mean < 18.0 || veryShortSentRatio > 0.36)) {
      suggestions.push(
        `检测到 ${styleIssueCounts.choppy_short} 处「孤立碎句 / 动作干打」：过多 4~14 字孤立叙述短段会显机械装腔，建议合并进上下文并补足动作余波。`
      );
    }
    if (styleIssueCounts.resume_list >= 1) {
      suggestions.push(
        `检测到 ${styleIssueCounts.resume_list} 处「简历式群像点名 / 分号排比描写」：一段内用分号密集罗列多人外貌标签是典型 AI 扩写痕迹，建议拆散到各自台词与互动中。`
      );
    }
    if (styleIssueCounts.parallel_aphorism >= 1) {
      suggestions.push(
        `检测到 ${styleIssueCounts.parallel_aphorism} 处「精致对仗 / 警句总结」：大模型偏爱“多一分……少一分……”或段尾孤立警句升华，建议停在具体画面与动作上。`
      );
    }
    if (styleIssueCounts.abstract_desc >= 2) {
      suggestions.push(
        `检测到 ${styleIssueCounts.abstract_desc} 处「抽象概念描写」：直接用“气息/压迫感/复杂/伪善”等词贴标签，建议改用听觉、触觉、微动作等物理白描。`
      );
    }
    if (styleIssueCounts.step_choreography >= 1) {
      suggestions.push(
        `检测到 ${styleIssueCounts.step_choreography} 处「步进式微动作链 / 道具特写」（实测防机审高危红区）：避免逐帧写“伸手→扯出→放进→沉下→数钱→装袋”或逐帧特效打斗，直接跳到关键结果并用对话带过。`
      );
    }
    if (styleIssueCounts.script_card >= 1) {
      suggestions.push(
        `检测到 ${styleIssueCounts.script_card} 处「短剧分镜 / 名片播报体」：删掉“画面切到/次日上午X点/人物名。身份。/手机响了一声：”等剧本式写法，改用自然场景衔接。`
      );
    }
    const commaCountAll = (normalized.match(/，/g) || []).length;
    const periodCountAll = (normalized.match(/。/g) || []).length;
    const commaPerPeriod = periodCountAll > 0 ? commaCountAll / periodCountAll : 0;
    const exclamQuestPer1kAll = totalChars > 0 ? (((normalized.match(/[！!？?]/g) || []).length * 1000) / totalChars) : 0;
    if (periodCountAll >= 12 && commaPerPeriod < 1.9) {
      suggestions.push(
        `句号偏密（逗号/句号比仅 ${commaPerPeriod.toFixed(2)}，实测易拉高 AI 检测值）：叙述段可适当改用“3~4 个逗号连缀的松散流水长句”，并穿插 2~4 句无动作标签的纯对话与少量生活流闲笔，打破 AI 均匀短句和零水分大纲感。`
      );
    }
    if (exclamQuestPer1kAll > 14.5) {
      suggestions.push(
        `感叹号/问号偏密（${exclamQuestPer1kAll.toFixed(1)} 次/千字）：实测过度廉价嘶吼与高频感叹号易推高 AI 概率，建议把非情绪爆点的感叹号改回平实句号，留出真实情绪落差。`
      );
    }
    if (suggestions.length === 0) {
      suggestions.push("当前文本在词库、句长节奏、叙事视角与起点/番茄/七猫人写基准上均表现自然，可进一步切到「读者审稿」做多读者人设剧情审稿。");
    }

    return {
      totalChars,
      paragraphCount: paragraphs.length,
      sentenceCount: sentenceLengths.length,
      overallScore,
      verdict,
      trainedModel: trainedModelResult,
      dimensions: [
        { key: "lexicon", label: "口癖词库密度", score: lexiconRisk, detail: `每千字 ${totalHitDensity.toFixed(1)} 次（共 ${allHits.length} 处）` },
        { key: "template", label: "情绪动作模板", score: templateRisk, detail: `每千字 ${templateDensity.toFixed(1)} 次（共 ${templateHits} 处）` },
        { key: "sentence", label: "句长均匀度风险", score: sentenceRisk, detail: `均值 ${sentenceStats.mean.toFixed(1)} 字 / CV ${sentenceStats.cv.toFixed(2)}` },
        { key: "paragraph", label: "段落均匀度风险", score: paragraphRisk, detail: `均值 ${paraStats.mean.toFixed(0)} 字 / CV ${paraStats.cv.toFixed(2)}` },
        { key: "camera", label: "摄像头感风险", score: cameraRisk, detail: `${cameraRiskParas.length} 段风险（高危 ${highCameraParas.length} 段）` }
      ],
      metrics: {
        totalHits: allHits.length,
        totalHitDensity,
        templateHits,
        templateDensity,
        categoryCounts,
        sentenceStats,
        uniformSentRatio,
        maxUniformStreak,
        paraStats,
        cameraRiskCount: cameraRiskParas.length,
        highCameraCount: highCameraParas.length,
        styleIssueCounts
      },
      topTerms,
      suggestions,
      paragraphs
    };
  }

  /**
   * 导出 Markdown 体检报告
   */
  function buildMarkdownReport(scopeTitle, result) {
    if (!result) return "";
    const lines = [
      `# 小说 AI 味体检报告 — ${scopeTitle}`,
      "",
      `- **生成时间**：${new Date().toLocaleString("zh-CN")}`,
      `- **分析字数**：${result.totalChars.toLocaleString()} 字（${result.paragraphCount} 段 / ${result.sentenceCount} 句）`,
      `- **综合 AI 味评分**：**${result.overallScore} / 100**（${result.verdict.label}）`,
      `- **总体诊断**：${result.verdict.summary}`,
      "",
      "## 一、五维风险指标",
      "| 维度 | 风险分 (0-100) | 实测数据 |",
      "| :--- | :---: | :--- |"
    ];
    for (const d of result.dimensions) {
      lines.push(`| ${d.label} | ${d.score} | ${d.detail} |`);
    }

    if (result.trainedModel) {
      const tm = result.trainedModel;
      lines.push(
        "",
        `## 跨平台人类爆款基准对照模型（偏离人类分布 AI 概率：${tm.probability}%）`,
        `> 人类基准库：${tm.meta.humanSamples} 本跨平台热门人写免费章（约 ${(tm.meta.humanChars || 0).toLocaleString()} 字，零测试集泄漏；人类特异度 ${tm.meta.humanSpecificity}%）`,
        "",
        "| 实测特征 | 当前稿件 | 人类爆款中位数 (P50) | 人类常态区间 (P25~P75) | 判定 |",
        "| :--- | :---: | :---: | :---: | :---: |"
      );
      for (const c of tm.comparisons) {
        lines.push(
          `| ${c.label} | ${c.value.toFixed(2)} | ${Number(c.humanBench).toFixed(2)} | ${Number(c.humanP25).toFixed(2)} ~ ${Number(c.humanP75).toFixed(2)} | ${c.leansAI ? "偏 AI 特征" : "符合人类常态"} |`
        );
      }
    }

    lines.push("", "## 二、高频命中 AI 词句 Top 15");
    if (result.topTerms.length === 0) {
      lines.push("未命中内置/自定义高危 AI 词条。");
    } else {
      lines.push("| 词条 / 模板 | 分类 | 命中次数 | 说明 |");
      lines.push("| :--- | :--- | :---: | :--- |");
      const cats = global.AItoNovelLexicon ? global.AItoNovelLexicon.CATEGORIES : {};
      for (const t of result.topTerms.slice(0, 15)) {
        const catLabel = cats[t.category] ? cats[t.category].label : t.category;
        lines.push(`| ${t.term} | ${catLabel} | ${t.count} | ${t.note || "-"} |`);
      }
    }

    const camParas = result.paragraphs.filter((p) => p.camera.level !== "none");
    lines.push("", `## 三、“摄像头感”风险段落（共 ${camParas.length} 处）`);
    if (camParas.length === 0) {
      lines.push("未检测到明显的机械旁观/摄像头感风险段落。");
    } else {
      camParas.slice(0, 12).forEach((p, idx) => {
        const snippet = p.text.length > 90 ? p.text.slice(0, 90) + "……" : p.text;
        lines.push(
          `${idx + 1}. **第 ${p.index + 1} 段**（${p.camera.level === "high" ? "高风险" : "中风险"} / ${p.camera.score}分）：${p.camera.reasons.join("；")}`,
          `   > ${snippet}`
        );
      });
    }

    lines.push("", "## 四、优先去 AI 味修改建议");
    result.suggestions.forEach((s, i) => {
      lines.push(`${i + 1}. ${s}`);
    });

    return lines.join("\n");
  }

  /**
   * 导出「去 AI 味逐句修改建议报告」（聚焦可落地改稿：全局优先动作 + 逐段定位原句 + 命中问题 + 改写方向）
   */
  function buildRevisionAdviceReport(scopeTitle, result) {
    if (!result) return "";
    const cats = global.AItoNovelLexicon ? global.AItoNovelLexicon.CATEGORIES : {};
    const lines = [
      `# 去 AI 味修改建议报告 — ${scopeTitle}`,
      "",
      `- **生成时间**：${new Date().toLocaleString("zh-CN")}`,
      `- **稿件规模**：${result.totalChars.toLocaleString()} 字（${result.paragraphCount} 段 / ${result.sentenceCount} 句）`,
      `- **当前 AI 味评分**：**${result.overallScore} / 100**（${result.verdict.label}）`,
      "",
      "## 一、全局优先改稿动作（按优先级排序）"
    ];

    result.suggestions.forEach((s, i) => {
      lines.push(`${i + 1}. ${s}`);
    });

    // 筛选最需要修改的风险段落（命中高权重 AI 词/句式、句式描写病征、或摄像头感风险）
    const riskParas = result.paragraphs
      .map((p) => {
        const hitWeight = p.hits.reduce((sum, h) => sum + (h.weight || 1), 0);
        const camWeight = p.camera.level === "high" ? 10 : p.camera.level === "medium" ? 5 : 0;
        const styleWeight = (p.styleIssues || []).length * 3.5;
        return { p, priority: hitWeight + camWeight + styleWeight };
      })
      .filter((x) => x.priority >= 2.2)
      .sort((a, b) => b.priority - a.priority)
      .slice(0, 45);

    lines.push("", `## 二、逐段定位与修改建议（共提取 ${riskParas.length} 处重点修改段落，含词汇、句式与描写病征）`);
    if (riskParas.length === 0) {
      lines.push("未检测到需要重点洗稿的高危段落，整体行文自然。");
    } else {
      riskParas.forEach(({ p }, idx) => {
        const uniqueIssues = [];
        const seen = new Set();
        for (const h of p.hits) {
          const key = h.term;
          if (seen.has(key)) continue;
          seen.add(key);
          const catLabel = cats[h.category] ? cats[h.category].label : h.category;
          uniqueIssues.push(`【词汇/句式】「${h.matchedText}」（${catLabel}）：${h.note || "建议替换为更自然的白描或口语动词"}`);
        }
        for (const iss of p.styleIssues || []) {
          uniqueIssues.push(`【描写/节奏 · ${iss.label}】${iss.detail}`);
        }
        if (p.camera.level !== "none") {
          uniqueIssues.push(`【叙事视角 · 摄像头感${p.camera.level === "high" ? "高" : "中"}风险】${p.camera.reasons.join("；")} → 建议贴紧主角主观视角与实时感官改写`);
        }

        lines.push(
          `### ${idx + 1}. 第 ${p.index + 1} 段`,
          `> **原文**：${p.text}`,
          "",
          "**问题与修改方向**："
        );
        uniqueIssues.forEach((u) => lines.push(`- ${u}`));
        lines.push("");
      });
    }

    lines.push(
      "## 三、洗稿复检清单",
      "- [ ] 句中解释性破折号「——」已大幅削减（每千字尽量 ≤ 0.5 次）",
      "- [ ] 孤立碎句干打已合并补足动作因果，平均句长回到 20~29 字常态区间",
      "- [ ] 高频 AI 口癖（稳稳 / 骤然 / 不由得 / 不是……而是 / 不是……，是…… / 分号）已替换",
      "- [ ] 改完后可重新拖入工具复检，对比历史记录分数变化"
    );

    return lines.join("\n");
  }

  global.AItoNovelAnalyzer = {
    countEffectiveChars,
    splitChapters,
    analyzeText,
    buildMarkdownReport,
    buildRevisionAdviceReport
  };
})(window);
