/**
 * AItoNovel 大规模人类爆款统计分布模型（零泄漏：完全不拿用户测试稿件训练！）
 * 人类热门基准库：227 本跨平台热门网文（{'番茄小说': 111, '起点中文网': 73, '七猫中文网': 19, '17K小说网': 12, '纵横中文网': 12}，约 563,637 字）
 * 人类样本特异度：93.0%
 */
(function (global) {
  global.AItoNovelTrainedModel = {
  "modelType": "one_class_human_distribution",
  "meta": {
    "trainedAt": "2026-12-29 14:57",
    "humanSamples": 227,
    "humanChars": 563637,
    "humanPlatforms": {
      "番茄小说": 111,
      "起点中文网": 73,
      "七猫中文网": 19,
      "17K小说网": 12,
      "纵横中文网": 12
    },
    "humanSpecificity": 93.0,
    "zeroAiLeakage": true
  },
  "features": [
    {
      "key": "para_mean",
      "label": "平均段长（字/段）",
      "unit": "字",
      "aiHigher": true,
      "weight": 0.4,
      "desc": "人类热门网文短段呼吸感强，AI 偏爱较长段落"
    },
    {
      "key": "short_para_ratio",
      "label": "短段占比（≤35字）",
      "unit": "%",
      "aiHigher": false,
      "weight": 0.35,
      "desc": "手机端爆款网文大量采用短段与单句成段"
    },
    {
      "key": "sent_mean",
      "label": "平均句长（字/句）",
      "unit": "字",
      "aiHigher": true,
      "weight": 0.35,
      "desc": "人类网文短平快，AI 偏爱较长复合句"
    },
    {
      "key": "emdash_per1k",
      "label": "破折号「——」密度",
      "unit": "/千字",
      "aiHigher": true,
      "weight": 1.25,
      "desc": "AI 极高频破折号结构指纹"
    },
    {
      "key": "exclam_quest_per1k",
      "label": "情绪标点「！？」密度",
      "unit": "/千字",
      "aiHigher": false,
      "weight": 0.65,
      "desc": "人类网文情绪起伏外放，AI 偏冷静扁平"
    },
    {
      "key": "colloquial_per1k",
      "label": "口语烟火气密度",
      "unit": "/千字",
      "aiHigher": false,
      "weight": 0.65,
      "desc": "啊/呢/吧/嘿等口语助词，体现活人感与网感"
    },
    {
      "key": "dialogue_ratio",
      "label": "对话占比",
      "unit": "%",
      "aiHigher": false,
      "weight": 0.3,
      "desc": "人类爆款靠人物交锋推进，AI 叙述解说偏多"
    },
    {
      "key": "ai_connective_per1k",
      "label": "AI 辩证/机械连接密度",
      "unit": "/千字",
      "aiHigher": true,
      "weight": 1.2,
      "desc": "不是而是、没有只是、紧接着、与此同时等"
    },
    {
      "key": "ai_cliche_per1k",
      "label": "高频 AI 口癖套话密度",
      "unit": "/千字",
      "aiHigher": true,
      "weight": 1.05,
      "desc": "稳稳、骤然、瞳孔骤缩、一丝、微不可察等"
    },
    {
      "key": "emotion_tpl_per1k",
      "label": "情绪/动作模板密度",
      "unit": "/千字",
      "aiHigher": true,
      "weight": 0.85,
      "desc": "闪过一丝XX、空气弥漫XX、目光落在等模板"
    }
  ],
  "humanStats": {
    "para_mean": {
      "mean": 31.642,
      "std": 15.533,
      "p10": 20.38,
      "p25": 23.882,
      "p50": 28.214,
      "p75": 34.26,
      "p90": 43.027,
      "n": 227
    },
    "short_para_ratio": {
      "mean": 67.61,
      "std": 19.392,
      "p10": 41.836,
      "p25": 59.428,
      "p50": 70.755,
      "p75": 81.977,
      "p90": 89.099,
      "n": 227
    },
    "sent_mean": {
      "mean": 26.274,
      "std": 10.221,
      "p10": 18.354,
      "p25": 20.881,
      "p50": 24.4,
      "p75": 29.398,
      "p90": 34.237,
      "n": 227
    },
    "emdash_per1k": {
      "mean": 0.476,
      "std": 0.883,
      "p10": 0.0,
      "p25": 0.0,
      "p50": 0.0,
      "p75": 0.636,
      "p90": 1.571,
      "n": 227
    },
    "exclam_quest_per1k": {
      "mean": 9.694,
      "std": 6.464,
      "p10": 2.841,
      "p25": 4.854,
      "p50": 8.2,
      "p75": 13.589,
      "p90": 18.289,
      "n": 227
    },
    "colloquial_per1k": {
      "mean": 5.908,
      "std": 2.825,
      "p10": 2.92,
      "p25": 4.024,
      "p50": 5.454,
      "p75": 7.417,
      "p90": 9.084,
      "n": 117
    },
    "dialogue_ratio": {
      "mean": 21.4,
      "std": 12.434,
      "p10": 6.412,
      "p25": 11.307,
      "p50": 19.657,
      "p75": 29.383,
      "p90": 40.333,
      "n": 227
    },
    "ai_connective_per1k": {
      "mean": 0.268,
      "std": 0.363,
      "p10": 0.0,
      "p25": 0.0,
      "p50": 0.0,
      "p75": 0.419,
      "p90": 0.847,
      "n": 117
    },
    "ai_cliche_per1k": {
      "mean": 0.804,
      "std": 0.792,
      "p10": 0.0,
      "p25": 0.0,
      "p50": 0.596,
      "p75": 1.317,
      "p90": 2.069,
      "n": 117
    },
    "emotion_tpl_per1k": {
      "mean": 0.156,
      "std": 0.33,
      "p10": 0.0,
      "p25": 0.0,
      "p50": 0.0,
      "p75": 0.287,
      "p90": 0.468,
      "n": 117
    }
  },
  "humanBenchmarks": {
    "para_mean": 28.21,
    "short_para_ratio": 70.75,
    "sent_mean": 24.4,
    "emdash_per1k": 0.0,
    "exclam_quest_per1k": 8.2,
    "colloquial_per1k": 5.45,
    "dialogue_ratio": 19.66,
    "ai_connective_per1k": 0.0,
    "ai_cliche_per1k": 0.6,
    "emotion_tpl_per1k": 0.0
  }
};
})(window);
