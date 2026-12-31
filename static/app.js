/**
 * AItoNovel 主交互控制器
 */
(function () {
  const Lexicon = window.AItoNovelLexicon;
  const Analyzer = window.AItoNovelAnalyzer;
  const Personas = window.AItoNovelPersonas;
  const EditorKB = window.AItoNovelEditorKB;

  const API_CONFIG_KEY = "aitonovel_api_config_v1";

  const PROVIDER_DEFAULTS = {
    deepseek: { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
    openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
    gemini: { baseUrl: "https://generativelanguage.googleapis.com", model: "gemini-2.5-flash" }
  };

  const state = {
    currentHistoryId: null,
    historyItems: [],
    filename: "",
    rawText: "",
    chapters: [],
    scope: "all", // "all" | "first3" | "custom" | number (chapter index)
    multiSelectMode: false,
    selectedChapterIndices: new Set(),
    hasRunCheckup: false,
    activeTab: "checkup", // "checkup" | "review" | "editor"
    reviewMode: "api", // "api" | "noapi"
    selectedPersonaIds: new Set(
      Personas.READER_PERSONAS.filter((p) => p.defaultSelected).map((p) => p.id)
    ),
    selectedTrapIds: new Set(["trap_dumb_villain", "trap_water", "trap_cardboard"]),
    lastAnalysis: null,
    lastDeepCheck: null, // { status, content, error, scopeTitle }
    lastReviews: [], // [{ persona, status, content, error }]
    selectedEditorId: "fanqie_male_ed", // "fanqie_male_ed" | "fanqie_female_ed" | "qidian_male_ed" | "qidian_female_ed"
    hasRunEditorPrecheck: false,
    editorPrecheck: null,
    editorMessages: [], // [{ role: "user"|"assistant", content, status?, error?, ts }]
    editorLoading: false,
    editorDocs: {
      outlineText: "",
      outlineName: "",
      settingText: "",
      settingName: ""
    },
    highlightFilters: {
      cliche_word: true,
      body_scene: true,
      ai_pattern: true,
      emotion_template: true,
      onlyRiskPara: false
    }
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add("hidden"), 2400);
  }

  function escapeHtml(str) {
    return (str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ==================== 稿件与范围管理 ====================
  function getSelectedChapterIndexSet() {
    if (!state.chapters.length) return new Set();
    if (state.scope === "all") {
      return new Set(state.chapters.map((c) => c.index));
    }
    if (state.scope === "first3") {
      return new Set(state.chapters.slice(0, 3).map((c) => c.index));
    }
    if (state.scope === "custom") {
      const valid = new Set(
        Array.from(state.selectedChapterIndices).filter((i) => i >= 0 && i < state.chapters.length)
      );
      return valid.size ? valid : new Set([0]);
    }
    const idx = Number(state.scope);
    return new Set([idx >= 0 && idx < state.chapters.length ? idx : 0]);
  }

  function getScopedData() {
    if (!state.chapters.length) {
      return { title: "未载入稿件", text: "", charCount: 0, chapters: [] };
    }
    if (state.scope === "all") {
      const text = state.chapters
        .map((c) => (state.chapters.length > 1 ? `${c.title}\n\n${c.content}` : c.content))
        .join("\n\n");
      return {
        title: `已导入全部章节（共 ${state.chapters.length} 章，连载片段）`,
        text,
        charCount: Analyzer.countEffectiveChars(text),
        chapters: state.chapters
      };
    }
    if (state.scope === "first3") {
      const slice = state.chapters.slice(0, 3);
      const text = slice.map((c) => `${c.title}\n\n${c.content}`).join("\n\n");
      return {
        title: `黄金前三章（${slice.map((c) => c.title).join(" / ")}）`,
        text,
        charCount: Analyzer.countEffectiveChars(text),
        chapters: slice
      };
    }
    if (state.scope === "custom") {
      const idxs = Array.from(getSelectedChapterIndexSet()).sort((a, b) => a - b);
      const slice = idxs.map((i) => state.chapters[i]).filter(Boolean);
      const text = slice.map((c) => `${c.title}\n\n${c.content}`).join("\n\n");
      const shortNames = slice.slice(0, 2).map((c) => c.title).join("、");
      const title =
        slice.length === 1
          ? slice[0].title
          : slice.length <= 2
          ? `自选 ${slice.length} 章（${shortNames}）`
          : `自选 ${slice.length} 章（${shortNames} 等）`;
      return {
        title,
        text,
        charCount: Analyzer.countEffectiveChars(text),
        chapters: slice
      };
    }
    const ch = state.chapters[state.scope] || state.chapters[0];
    return {
      title: ch.title,
      text: ch.content,
      charCount: ch.charCount,
      chapters: [ch]
    };
  }

  function resetWorkspaceForNew() {
    state.currentHistoryId = null;
    state.filename = "";
    state.rawText = "";
    state.chapters = [];
    state.scope = "all";
    state.multiSelectMode = false;
    state.selectedChapterIndices = new Set();
    state.hasRunCheckup = false;
    state.lastAnalysis = null;
    state.lastDeepCheck = null;
    state.lastReviews = [];
    state.hasRunEditorPrecheck = false;
    state.editorPrecheck = null;
    state.editorMessages = [];
    state.editorLoading = false;
    if ($("btnRunApiReview")) $("btnRunApiReview").textContent = "开始多读者并行审稿";
    state.editorDocs = { outlineText: "", outlineName: "", settingText: "", settingName: "" };
    if ($("outlineTextarea")) {
      $("outlineTextarea").value = "";
      $("outlineTextarea").classList.add("hidden");
    }
    if ($("settingTextarea")) {
      $("settingTextarea").value = "";
      $("settingTextarea").classList.add("hidden");
    }
    renderEditorDocsUI();
    if ($("pasteTextarea")) $("pasteTextarea").value = "";
    if ($("pasteBox")) $("pasteBox").classList.add("hidden");
    renderChapterList();
    renderCheckupStage();
    renderDeepAiCheckCard();
    refreshReviewView();
    renderApiReviewCards();
    refreshEditorView();
    fetchHistoryList();
    showToast("已清空工作区，可导入或粘贴新稿件（旧记录已保留在历史记录中）");
  }

  function renderCheckupStage() {
    const scoped = getScopedData();
    if (!scoped.text) {
      $("checkupEmpty").classList.remove("hidden");
      $("checkupReady").classList.add("hidden");
      $("checkupDashboard").classList.add("hidden");
      state.lastAnalysis = null;
      return;
    }
    if (!state.hasRunCheckup) {
      $("checkupEmpty").classList.add("hidden");
      $("checkupReady").classList.remove("hidden");
      $("checkupDashboard").classList.add("hidden");
      $("readyTitle").textContent = `已载入：${state.filename}`;
      $("readyMeta").textContent = `当前范围「${scoped.title}」（共 ${scoped.charCount.toLocaleString()} 字）。可继续拖入更多文件追加合并，准备好后点击下方按钮开始 AI 味体检。`;
      return;
    }
    runCheckupAndRender();
  }

  function loadManuscript(filename, text, opts = {}) {
    const clean = (text || "").trim();
    if (!clean) {
      showToast("文本内容为空");
      return;
    }
    const isHistoryRestore = Boolean(opts.historyId);
    state.currentHistoryId = opts.historyId || `rec_${Date.now()}`;
    state.filename = filename || "粘贴稿件";
    state.rawText = clean;
    state.chapters = Analyzer.splitChapters(clean);
    state.scope = state.chapters.length > 1 ? "all" : 0;
    state.hasRunCheckup = Boolean(opts.autoRunCheckup);
    state.hasRunEditorPrecheck = false;
    state.editorPrecheck = null;
    state.lastDeepCheck = null;
    state.lastReviews = Array.isArray(opts.reviews) ? opts.reviews : [];

    renderChapterList();
    renderCheckupStage();
    renderDeepAiCheckCard();
    refreshReviewView();
    renderApiReviewCards();
    if (opts.editorChat && Array.isArray(opts.editorChat.messages)) {
      if (opts.editorChat.editorId) {
        const resolved = EditorKB.resolveEditorPersona ? EditorKB.resolveEditorPersona(opts.editorChat.editorId) : null;
        state.selectedEditorId = resolved ? resolved.id : opts.editorChat.editorId;
      }
      state.editorMessages = opts.editorChat.messages;
      renderEditorPersonaGrid();
    } else {
      state.editorMessages = [];
    }
    if (opts.editorDocs && typeof opts.editorDocs === "object") {
      state.editorDocs = {
        outlineText: opts.editorDocs.outlineText || "",
        outlineName: opts.editorDocs.outlineName || "",
        settingText: opts.editorDocs.settingText || "",
        settingName: opts.editorDocs.settingName || ""
      };
      if ($("outlineTextarea")) $("outlineTextarea").value = state.editorDocs.outlineText;
      if ($("settingTextarea")) $("settingTextarea").value = state.editorDocs.settingText;
      renderEditorDocsUI();
    } else if (isHistoryRestore) {
      state.editorDocs = { outlineText: "", outlineName: "", settingText: "", settingName: "" };
      if ($("outlineTextarea")) {
        $("outlineTextarea").value = "";
        $("outlineTextarea").classList.add("hidden");
      }
      if ($("settingTextarea")) {
        $("settingTextarea").value = "";
        $("settingTextarea").classList.add("hidden");
      }
      renderEditorDocsUI();
    }
    refreshEditorView();

    if (!opts.skipSaveHistory && state.hasRunCheckup) {
      saveCurrentToHistory();
    }
    showToast(
      state.hasRunCheckup
        ? `已恢复「${state.filename}」，共 ${state.chapters.length} 章`
        : `已载入「${state.filename}」（共 ${state.chapters.length} 章），点击「开始 AI 味体检」即可检测`
    );
  }

  async function fetchHistoryList() {
    try {
      const resp = await fetch("/api/history");
      const data = await resp.json();
      if (resp.ok && data.ok) {
        state.historyItems = data.items || [];
        renderHistoryBadgesAndEmpty();
      }
    } catch (_) {}
  }

  async function saveCurrentToHistory() {
    if (!state.rawText || !state.chapters.length) return;
    const totalChars = state.chapters.reduce((sum, c) => sum + c.charCount, 0);
    const analysis = state.lastAnalysis;
    const doneReviews = state.lastReviews
      .filter((r) => r.status === "done")
      .map((r) => ({ persona: r.persona, status: r.status, content: r.content, error: "" }));

    try {
      const resp = await fetch("/api/history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: state.currentHistoryId,
          filename: state.filename,
          charCount: totalChars,
          chapterCount: state.chapters.length,
          overallScore: analysis ? analysis.overallScore : null,
          verdictLabel: analysis ? analysis.verdict.label : "",
          modelProb: analysis && analysis.trainedModel ? analysis.trainedModel.probability : null,
          reviewCount: doneReviews.length,
          text: state.rawText,
          reviews: doneReviews,
          editorChat: state.editorMessages.length
            ? {
                editorId: state.selectedEditorId,
                messages: state.editorMessages.filter((m) => m.status !== "loading")
              }
            : null,
          editorDocs:
            state.editorDocs.outlineText || state.editorDocs.settingText
              ? { ...state.editorDocs }
              : null
        })
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        await fetchHistoryList();
      }
    } catch (_) {}
  }

  async function openHistoryRecord(recId) {
    try {
      const resp = await fetch(`/api/history/${encodeURIComponent(recId)}`);
      const data = await resp.json();
      if (!resp.ok || !data.ok || !data.item) {
        throw new Error(data.error || "记录读取失败");
      }
      const item = data.item;
      $("historyModal").classList.add("hidden");
      loadManuscript(item.filename, item.text, {
        historyId: item.id,
        reviews: item.reviews || [],
        editorChat: item.editorChat || null,
        editorDocs: item.editorDocs || null,
        skipSaveHistory: true,
        autoRunCheckup: true
      });
    } catch (err) {
      showToast("打开历史记录失败：" + err.message);
    }
  }

  async function deleteHistoryRecord(recId) {
    try {
      await fetch(`/api/history/${encodeURIComponent(recId)}`, { method: "DELETE" });
      await fetchHistoryList();
      renderHistoryModal();
      showToast("已删除该条历史记录");
    } catch (_) {}
  }

  function renderHistoryBadgesAndEmpty() {
    const badge = $("historyCountBadge");
    if (badge) badge.textContent = String(state.historyItems.length);

    const emptyRecent = $("emptyRecentHistory");
    if (!emptyRecent) return;
    if (!state.historyItems.length) {
      emptyRecent.classList.add("hidden");
      emptyRecent.innerHTML = "";
      return;
    }
    emptyRecent.classList.remove("hidden");
    const top3 = state.historyItems.slice(0, 3);
    emptyRecent.innerHTML =
      `<div class="empty-recent-title">最近体检记录（点击直接恢复）</div>` +
      top3
        .map((it) => {
          const sc = typeof it.overallScore === "number" ? `${it.overallScore}分 · ${it.verdictLabel}` : "已保存";
          return `
            <button type="button" class="recent-item-btn" data-open-his="${escapeHtml(it.id)}">
              <strong>${escapeHtml(it.filename)}</strong>
              <span class="muted-small">${it.chapterCount}章 · ${(it.charCount || 0).toLocaleString()}字 · ${escapeHtml(sc)}</span>
            </button>
          `;
        })
        .join("");

    emptyRecent.querySelectorAll("[data-open-his]").forEach((btn) => {
      btn.addEventListener("click", () => openHistoryRecord(btn.dataset.openHis));
    });
  }

  function renderHistoryModal() {
    const listEl = $("historyList");
    if (!state.historyItems.length) {
      listEl.innerHTML = `<div class="empty-hint">暂无历史记录，导入或粘贴稿件分析后会自动保存在本地。</div>`;
      return;
    }
    listEl.innerHTML = state.historyItems
      .map((it) => {
        const sColor = typeof it.overallScore === "number" ? scoreColor(it.overallScore) : "#646c79";
        const scoreTag =
          typeof it.overallScore === "number"
            ? `<span class="verdict-badge" style="background:${sColor}1a;color:${sColor}">AI味 ${it.overallScore}分 · ${escapeHtml(it.verdictLabel)}</span>`
            : "";
        const reviewTag = it.reviewCount > 0 ? `<span class="pill-neutral">${it.reviewCount} 份审稿</span>` : "";
        return `
          <div class="history-row">
            <div class="history-row-main">
              <div class="history-row-top">
                <strong>${escapeHtml(it.filename)}</strong>
                ${scoreTag}
                ${reviewTag}
              </div>
              <div class="muted-small">${escapeHtml(it.savedAt)} · ${it.chapterCount} 章 · ${(it.charCount || 0).toLocaleString()} 字</div>
            </div>
            <div class="btn-group">
              <button class="btn btn-primary btn-xs his-open" data-id="${escapeHtml(it.id)}">打开恢复</button>
              <button class="btn btn-ghost btn-xs his-del" data-id="${escapeHtml(it.id)}">删除</button>
            </div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll(".his-open").forEach((btn) => {
      btn.addEventListener("click", () => openHistoryRecord(btn.dataset.id));
    });
    listEl.querySelectorAll(".his-del").forEach((btn) => {
      btn.addEventListener("click", () => deleteHistoryRecord(btn.dataset.id));
    });
  }

  function renderChapterList() {
    const listEl = $("chapterList");
    const quickBar = $("scopeQuickBar");
    const metaEl = $("manuscriptMeta");

    if (!state.chapters.length) {
      metaEl.textContent = "未载入稿件";
      quickBar.classList.add("hidden");
      listEl.innerHTML = `<div class="empty-hint">上传或粘贴稿件后，将在此自动显示切分后的章节目录。</div>`;
      return;
    }

    const totalChars = state.chapters.reduce((sum, c) => sum + c.charCount, 0);
    const checkedSet = getSelectedChapterIndexSet();
    if (state.scope === "custom") {
      const selChars = Array.from(checkedSet).reduce(
        (sum, idx) => sum + (state.chapters[idx] ? state.chapters[idx].charCount : 0),
        0
      );
      metaEl.textContent = `已选 ${checkedSet.size}/${state.chapters.length} 章 · ${selChars.toLocaleString()} 字`;
    } else {
      metaEl.textContent = `${state.chapters.length} 章 · ${totalChars.toLocaleString()} 字`;
    }

    if (state.chapters.length > 1) {
      quickBar.classList.remove("hidden");
      quickBar.querySelectorAll(".scope-pill").forEach((btn) => {
        const s = btn.dataset.scope;
        if (s === "toggleMulti") {
          btn.textContent = state.multiSelectMode ? "切换单选" : "多选章节";
          btn.classList.toggle("active", state.multiSelectMode);
        } else {
          btn.classList.toggle("active", !state.multiSelectMode && state.scope === s);
        }
      });
    } else {
      quickBar.classList.add("hidden");
    }

    const showCheck = state.chapters.length > 1 && state.multiSelectMode;
    listEl.innerHTML = state.chapters
      .map((ch) => {
        const isChecked = checkedSet.has(ch.index);
        return `
          <div class="chapter-item ${isChecked ? "active" : ""}" data-ch-index="${ch.index}" role="button" tabindex="0">
            ${
              showCheck
                ? `<input type="checkbox" class="chapter-check" data-ch-index="${ch.index}" ${isChecked ? "checked" : ""} title="勾选可多选章节组合分析" />`
                : ""
            }
            <span class="chapter-item-title" title="${escapeHtml(ch.title)}">${escapeHtml(ch.title)}</span>
            <span class="chapter-item-meta">${ch.charCount.toLocaleString()} 字</span>
          </div>
        `;
      })
      .join("");

    const toggleChapterIndex = (idx) => {
      const next = new Set(getSelectedChapterIndexSet());
      if (next.has(idx)) {
        if (next.size <= 1) {
          showToast("至少需要保留选中 1 章");
          renderChapterList();
          return;
        }
        next.delete(idx);
      } else {
        next.add(idx);
      }
      if (next.size === state.chapters.length) {
        state.scope = "all";
        state.selectedChapterIndices = new Set();
      } else if (next.size === 1) {
        state.scope = Array.from(next)[0];
        state.selectedChapterIndices = new Set();
      } else {
        state.scope = "custom";
        state.selectedChapterIndices = next;
      }
      renderChapterList();
      renderCheckupStage();
      refreshReviewView();
      refreshEditorView();
    };

    listEl.querySelectorAll(".chapter-check").forEach((chk) => {
      chk.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleChapterIndex(Number(chk.dataset.chIndex));
      });
    });

    listEl.querySelectorAll(".chapter-item").forEach((row) => {
      row.addEventListener("click", (e) => {
        const idx = Number(row.dataset.chIndex);
        if (state.multiSelectMode || e.ctrlKey || e.metaKey) {
          if (!state.multiSelectMode) state.multiSelectMode = true;
          toggleChapterIndex(idx);
          return;
        }
        state.scope = idx;
        state.selectedChapterIndices = new Set();
        renderChapterList();
        renderCheckupStage();
        refreshReviewView();
        refreshEditorView();
      });
    });
  }

  // ==================== TAB 1: AI 味体检 ====================
  function scoreColor(score) {
    if (score >= 70) return "#dc2626";
    if (score >= 48) return "#ea580c";
    if (score >= 26) return "#ca8a04";
    return "#16a34a";
  }

  function renderRadarSvg(dimensions) {
    const size = 270;
    const cx = size / 2;
    const cy = size / 2 + 4;
    const maxR = 88;
    const count = dimensions.length;

    const polar = (idx, r) => {
      const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
      return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
    };

    const gridLevels = [0.25, 0.5, 0.75, 1.0];
    const gridPolys = gridLevels
      .map((lvl) => {
        const pts = dimensions.map((_, i) => polar(i, maxR * lvl).join(",")).join(" ");
        return `<polygon points="${pts}" fill="none" stroke="#e2dfd7" stroke-width="1" />`;
      })
      .join("");

    const axes = dimensions
      .map((d, i) => {
        const [x, y] = polar(i, maxR);
        const [lx, ly] = polar(i, maxR + 24);
        const anchor = lx < cx - 10 ? "end" : lx > cx + 10 ? "start" : "middle";
        return `
          <line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#e2dfd7" stroke-width="1" />
          <text x="${lx}" y="${ly + 4}" text-anchor="${anchor}" font-size="11.5" fill="#4b5563" font-weight="600">${escapeHtml(d.label)}</text>
        `;
      })
      .join("");

    const dataPts = dimensions
      .map((d, i) => polar(i, maxR * Math.max(0.06, d.score / 100)).join(","))
      .join(" ");

    const dots = dimensions
      .map((d, i) => {
        const [x, y] = polar(i, maxR * Math.max(0.06, d.score / 100));
        return `<circle cx="${x}" cy="${y}" r="4" fill="#2f54eb" stroke="#fff" stroke-width="1.5" />`;
      })
      .join("");

    return `
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-label="AI味五维雷达图">
        ${gridPolys}
        ${axes}
        <polygon points="${dataPts}" fill="rgba(47, 84, 235, 0.20)" stroke="#2f54eb" stroke-width="2" />
        ${dots}
      </svg>
    `;
  }

  function renderHighlightedParagraphs(result) {
    const container = $("highlightedReader");
    const filters = state.highlightFilters;
    const cats = Lexicon.CATEGORIES;

    const visibleParas = result.paragraphs.filter((p) => {
      if (!filters.onlyRiskPara) return true;
      const hasVisibleHit = p.hits.some((h) => filters[h.category]);
      const hasStyle = (p.styleIssues || []).length > 0;
      return hasVisibleHit || p.camera.level !== "none" || hasStyle;
    });

    if (visibleParas.length === 0) {
      container.innerHTML = `<div class="empty-hint">当前筛选条件下没有命中风险段落。</div>`;
      return;
    }

    const html = visibleParas
      .map((p) => {
        const activeHits = p.hits.filter((h) => filters[h.category]);
        let cursor = 0;
        let parts = [];
        for (const h of activeHits) {
          if (h.start > cursor) {
            parts.push(escapeHtml(p.text.slice(cursor, h.start)));
          }
          const catLabel = cats[h.category] ? cats[h.category].label : h.category;
          const tip = `${catLabel}：${h.term}${h.note ? " — " + h.note : ""}`;
          parts.push(
            `<mark class="hl hl-${h.category}" title="${escapeHtml(tip)}">${escapeHtml(
              p.text.slice(h.start, h.end)
            )}</mark>`
          );
          cursor = h.end;
        }
        if (cursor < p.text.length) {
          parts.push(escapeHtml(p.text.slice(cursor)));
        }

        const styleIssues = p.styleIssues || [];
        const primaryStyleType = styleIssues.length > 0 ? styleIssues[0].type : "";
        const camClass =
          p.camera.level === "high"
            ? "camera-high"
            : p.camera.level === "medium"
            ? "camera-medium"
            : primaryStyleType
            ? `style-para-${primaryStyleType}`
            : "";

        const camBadge =
          p.camera.level !== "none"
            ? `<div><span class="para-meta-tag ${p.camera.level === "medium" ? "medium" : ""}">📷 摄像头感${
                p.camera.level === "high" ? "高" : "中"
              }风险（${p.camera.score}分）：${escapeHtml(p.camera.reasons.join("；"))}</span></div>`
            : "";

        const styleIcons = {
          long_complex: "📏",
          choppy_short: "⚡",
          parallel_aphorism: "🎭",
          resume_list: "📋",
          abstract_desc: "🌫️",
          step_choreography: "🎬",
          script_card: "📺"
        };
        const styleBadges = styleIssues
          .map(
            (iss) =>
              `<div><span class="para-meta-tag style-tag-${escapeHtml(iss.type)}">${styleIcons[iss.type] || "✍️"} ${escapeHtml(iss.label)}：${escapeHtml(iss.detail)}</span></div>`
          )
          .join("");

        return `<div class="reader-para ${camClass}">${camBadge}${styleBadges}<div>${parts.join("")}</div></div>`;
      })
      .join("");

    container.innerHTML = html;
  }

  function runCheckupAndRender() {
    const scoped = getScopedData();
    if (!scoped.text) {
      $("checkupEmpty").classList.remove("hidden");
      $("checkupReady").classList.add("hidden");
      $("checkupDashboard").classList.add("hidden");
      state.lastAnalysis = null;
      return;
    }

    const activeLexicon = Lexicon.getActiveLexicon();
    const result = Analyzer.analyzeText(scoped.text, activeLexicon);
    state.lastAnalysis = result;

    $("checkupEmpty").classList.add("hidden");
    $("checkupReady").classList.add("hidden");
    $("checkupDashboard").classList.remove("hidden");

    // 总分与判定
    const ring = $("scoreRing");
    const sColor = scoreColor(result.overallScore);
    ring.style.borderColor = sColor;
    $("overallScoreValue").textContent = result.overallScore;
    $("overallScoreValue").style.color = sColor;

    $("currentScopeTitle").textContent = scoped.title;
    const badge = $("verdictBadge");
    badge.textContent = result.verdict.label;
    badge.style.background = sColor + "1a";
    badge.style.color = sColor;

    $("verdictSummary").textContent = result.verdict.summary;
    $("basicStatsRow").innerHTML = `
      <span>有效字数：<strong>${result.totalChars.toLocaleString()}</strong></span>
      <span>段落数：<strong>${result.paragraphCount}</strong></span>
      <span>句子数：<strong>${result.sentenceCount}</strong></span>
      <span>词库命中：<strong>${result.metrics.totalHits}</strong> 处（${result.metrics.totalHitDensity.toFixed(1)}/千字）</span>
    `;

    // 雷达图
    $("radarChartContainer").innerHTML = renderRadarSvg(result.dimensions);

    // 五维进度条
    $("dimensionBars").innerHTML = result.dimensions
      .map((d) => {
        const c = scoreColor(d.score);
        return `
          <div class="dim-row">
            <div class="dim-row-top">
              <span class="dim-label">${escapeHtml(d.label)} <strong style="color:${c}">${d.score}</strong></span>
              <span class="dim-detail">${escapeHtml(d.detail)}</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${d.score}%;background:${c}"></div>
            </div>
          </div>
        `;
      })
      .join("");

    // 结构细项
    const m = result.metrics;
    $("structureMetrics").innerHTML = `
      <div class="metric-mini">
        <div class="metric-mini-label">句长均值 / 标准差</div>
        <div class="metric-mini-value">${m.sentenceStats.mean.toFixed(1)} 字 / σ=${m.sentenceStats.stdDev.toFixed(1)}</div>
      </div>
      <div class="metric-mini">
        <div class="metric-mini-label">句长方差 / 均质连击</div>
        <div class="metric-mini-value">${m.sentenceStats.variance.toFixed(1)} / 最长 ${m.maxUniformStreak} 句</div>
      </div>
      <div class="metric-mini">
        <div class="metric-mini-label">段长均值 / 离散系数</div>
        <div class="metric-mini-value">${m.paraStats.mean.toFixed(0)} 字 / CV=${m.paraStats.cv.toFixed(2)}</div>
      </div>
      <div class="metric-mini">
        <div class="metric-mini-label">摄像头感风险段落</div>
        <div class="metric-mini-value">${m.cameraRiskCount} 段（高危 ${m.highCameraCount} 段）</div>
      </div>
    `;

    // 实测语料对照模型渲染
    if (result.trainedModel) {
      const tm = result.trainedModel;
      const pColor = scoreColor(tm.probability);
      const platText = tm.meta.humanPlatforms
        ? Object.entries(tm.meta.humanPlatforms)
            .map(([k, v]) => `${k}${v}本`)
            .join(" / ")
        : "多平台";
      const blindPart = tm.meta.aiBlindRecall
        ? ` · 未见 AI 盲测检出 ${tm.meta.aiBlindRecall}%`
        : "";
      $("modelMetaSummary").textContent = `零泄漏基准：${tm.meta.humanSamples} 本人类热门网文（${platText}，约 ${(
        tm.meta.humanChars || 0
      ).toLocaleString()} 字，人写通过率 ${tm.meta.humanSpecificity}%${blindPart}）`;
      const pBadge = $("modelProbBadge");
      pBadge.textContent = `偏离人类基准 AI 概率：${tm.probability}%`;
      pBadge.style.background = pColor + "1a";
      pBadge.style.color = pColor;

      $("benchmarkTableWrap").innerHTML = tm.comparisons
        .map((c) => {
          const pillCls = c.leansAI ? "bench-pill-ai" : "bench-pill-human";
          const pillText = c.leansAI ? "偏离人写常态" : "人类爆款区间";
          return `
            <div class="bench-item ${c.leansAI ? "is-ai" : "is-human"}">
              <div class="bench-top">
                <span class="bench-label">${escapeHtml(c.label)}</span>
                <span class="bench-pill ${pillCls}">${pillText}</span>
              </div>
              <div class="bench-val">${c.value.toFixed(2)} <span class="muted-small">${escapeHtml(c.unit)}</span></div>
              <div class="bench-refs">
                <span>人写中位 <strong>${Number(c.humanBench).toFixed(2)}</strong></span>
                <span>常态 <strong>${Number(c.humanP25).toFixed(1)}~${Number(c.humanP75).toFixed(1)}</strong></span>
              </div>
              <div class="bench-desc">${escapeHtml(c.desc)}</div>
            </div>
          `;
        })
        .join("");
    }

    // Top 词条
    $("totalHitsBadge").textContent = `共 ${m.totalHits} 处命中`;
    if (result.topTerms.length === 0) {
      $("topTermsList").innerHTML = `<div class="muted-small">未命中高危 AI 套话，文字很干净！</div>`;
    } else {
      $("topTermsList").innerHTML = result.topTerms
        .map((t) => {
          const cat = Lexicon.CATEGORIES[t.category] || { color: "#4b5563", bg: "#f3f4f6" };
          return `
            <span class="term-chip" style="background:${cat.bg};border-color:${cat.color}55;color:${cat.color}" title="${escapeHtml(t.note || "")}">
              <span>${escapeHtml(t.term)}</span>
              <span class="term-count">×${t.count}</span>
            </span>
          `;
        })
        .join("");
    }

    // 建议
    $("suggestionsList").innerHTML = result.suggestions.map((s) => `<li>${escapeHtml(s)}</li>`).join("");

    // 原文高亮
    renderHighlightedParagraphs(result);
  }

  // ==================== TAB 1: AI 深度语义/语序精查（复用 API 配置） ====================
  function buildDeepAiFlavorPrompt(scopeTitle, novelText) {
    const systemPrompt = `你是一位极其毒舌、语感极佳的中国网文资深主编（常年审起点/番茄/七猫投稿），专门负责揪出大模型写小说时的「深层 AI 味、伪人感与平台机审高危结构」。
你不只看高频词和标点，更擅长识别纯规则抓不出来的深层问题与机审红区：
1. **反人类语序与倒装断句**（如“前提是，今晚那碗醒神汤他喝下去。”这种别扭语序或刻意抖机灵断句）；
2. **步进式微动作链与逐帧特效分镜**（如“伸手→扯出→放进→翘起→沉下→数钱→装袋”或逐帧打斗特效，实测最易触发 AI 检测标红）；
3. **短剧分镜切场、冒号播报体与教材式比喻**（如“画面切到……”“红墨落定：……”“人物名。身份。”“细得像蚊子/红得像核桃/哑得像拉风箱”）；
4. **零水分大纲推进感与廉价对话标签**（每句话都在 100% 推进大纲毫无生活闲笔，且每句台词都绑着“冷笑一声说道/沉默了两秒/全场静了一秒”，或用“讲真/好家伙/这孙子”式 AI 伪第一人称吐槽腔）；
5. **情绪贴标签、过度感叹号嘶吼与精致对仗总结**（用工整排比和段尾警句强行升华，缺乏生活烟火气）。
给出「人话改写」示范时，优先采用**松散逗号流水句（3~4个逗号自然连缀）+ 2~4句无动作标签的纯对话 + 接地气的生活流细节/适度闲笔**，克制感叹号与比喻。
请务必引用原文真实句子，拒绝空泛套话；严格实事求是，宁缺毋滥，严禁为了凑条数把正常文学描写硬说成 AI 味。`;

    const userPrompt = `请对下面这份小说稿件（范围：${scopeTitle}，约 ${novelText.replace(/\s+/g, "").length} 字）做一次【逐句语序与伪人感深度去 AI 味精查】，严格按以下 3 个板块输出 Markdown：

### 1. 深度语感 AI 味评分（0~100）与一句话诊断
- 给出综合语感 AI 味评分（0=完全活人网文，100=一眼重度机写），客观指出整体语感亮点与最暴露 AI 身份的核心习惯（若整体已很自然，请如实肯定）。

### 2. 逐句「不像人话 / 语序别扭」定位与改写（不设条数上下限：发现多少真实问题就列多少，重度 AI 味请全部揪出，严禁凑数也不遗漏）
每条按固定格式：
- **级别**：\`[明显 AI 味/语病]\` 或 \`[轻微可更顺口]\`
- **原文**：『摘录原文完整句子』
- **病因**：（语序倒装 / 伪人隐喻 / 动作干打 / 翻译腔长句 / 端着说教 / 精致对仗等，一针见血说明问题）
- **人话改写**：『给出更自然、接地气、有网文呼吸感的改写示范』

### 3. 去 AI 味优先改稿建议（按实际问题轻重逐条给出，不限条数，针对本稿件定制）

================ 待精查小说正文开始 ================
${novelText}
================ 待精查小说正文结束 ================`;

    return { systemPrompt, userPrompt };
  }

  function renderDeepAiCheckCard() {
    const card = $("deepAiCheckCard");
    if (!card) return;
    const dc = state.lastDeepCheck;
    if (!dc) {
      card.classList.add("hidden");
      return;
    }
    card.classList.remove("hidden");
    const badge = $("deepAiStatusBadge");
    const body = $("deepAiResultBody");
    const btnCopy = $("btnCopyDeepResult");
    const btnExp = $("btnExportDeepResult");

    if (dc.status === "loading") {
      badge.className = "review-status status-loading";
      badge.textContent = dc.progressText || "深度精查中...";
      btnCopy.classList.add("hidden");
      btnExp.classList.add("hidden");
      const progressLine = dc.progressDetail
        ? `<div class="muted-small" style="margin-bottom:8px;">${escapeHtml(dc.progressDetail)}</div>`
        : `<div class="muted-small">正在调用已配置的 API，逐句扫描「${escapeHtml(dc.scopeTitle)}」中的别扭语序、伪人表达与翻译腔，请稍候...</div>`;
      body.innerHTML = dc.content ? progressLine + renderSimpleMarkdown(dc.content) : progressLine;
    } else if (dc.status === "error") {
      badge.className = "review-status status-error";
      badge.textContent = "请求失败";
      btnCopy.classList.add("hidden");
      btnExp.classList.add("hidden");
      body.innerHTML = `<div style="color:#b91c1c">${escapeHtml(dc.error)}</div>`;
    } else {
      badge.className = "review-status status-done";
      badge.textContent = "精查完成";
      btnCopy.classList.remove("hidden");
      btnExp.classList.remove("hidden");
      body.innerHTML = renderSimpleMarkdown(dc.content);
    }
  }

  function buildDeepCheckBatches(scoped) {
    const MAX_SINGLE_CHARS = 10000;
    const TARGET_BATCH_CHARS = 8500;
    const totalChars = Analyzer.countEffectiveChars(scoped.text);
    if (totalChars <= MAX_SINGLE_CHARS) {
      return [{ title: scoped.title, text: scoped.text }];
    }

    // 优先按当前选中范围内的章节自然分批，避免单次发给中转站字数过大触发 Cloudflare 524 超时
    const selectedChs = [];
    if (state.chapters.length > 1) {
      if (state.scope === "all") {
        selectedChs.push(...state.chapters);
      } else if (state.scope === "first3") {
        selectedChs.push(...state.chapters.slice(0, 3));
      } else if (Array.isArray(state.scope)) {
        state.scope
          .filter((i) => typeof i === "number" && state.chapters[i])
          .sort((a, b) => a - b)
          .forEach((i) => selectedChs.push(state.chapters[i]));
      }
    }

    if (selectedChs.length > 1) {
      const batches = [];
      let curChs = [];
      let curChars = 0;
      const flush = () => {
        if (!curChs.length) return;
        const t =
          curChs.length === 1
            ? curChs[0].title
            : `${curChs[0].title} ~ ${curChs[curChs.length - 1].title}（共 ${curChs.length} 章）`;
        batches.push({
          title: t,
          text: curChs.map((c) => `${c.title}\n\n${c.content}`).join("\n\n")
        });
        curChs = [];
        curChars = 0;
      };
      for (const ch of selectedChs) {
        const chLen = Analyzer.countEffectiveChars(ch.content);
        if (curChs.length > 0 && curChars + chLen > TARGET_BATCH_CHARS) {
          flush();
        }
        curChs.push(ch);
        curChars += chLen;
      }
      flush();
      if (batches.length > 1) return batches;
    }

    // 单章超长或未分章时，按段落切分为约 8500 字/批
    const paras = scoped.text.split(/\n+/);
    const batches = [];
    let buf = [];
    let bufChars = 0;
    for (const p of paras) {
      const pLen = Analyzer.countEffectiveChars(p);
      if (buf.length > 0 && bufChars + pLen > TARGET_BATCH_CHARS) {
        batches.push({ title: `${scoped.title} · 第 ${batches.length + 1} 段`, text: buf.join("\n\n") });
        buf = [];
        bufChars = 0;
      }
      buf.push(p);
      bufChars += pLen;
    }
    if (buf.length) {
      batches.push({ title: `${scoped.title} · 第 ${batches.length + 1} 段`, text: buf.join("\n\n") });
    }
    return batches;
  }

  async function runDeepAiCheck() {
    const scoped = getScopedData();
    if (!scoped.text) {
      showToast("请先导入或粘贴小说稿件");
      return;
    }
    const cfg = saveApiConfig();
    if (!cfg.apiKey) {
      if ($("sidebarApiDetails")) $("sidebarApiDetails").open = true;
      showToast("请先在左侧栏填写你的 API Key（或点「复制精查提示词」免 API 使用）");
      if ($("apiKey")) $("apiKey").focus();
      return;
    }
    const batches = buildDeepCheckBatches(scoped);
    const btn = $("btnDeepAiCheck");
    btn.disabled = true;
    btn.textContent = batches.length > 1 ? `⚡ 分批精查中 (1/${batches.length})...` : "⚡ 深度精查中...";

    state.lastDeepCheck = {
      status: "loading",
      content: "",
      error: "",
      scopeTitle: scoped.title,
      progressText: batches.length > 1 ? `分批精查 1/${batches.length}...` : "深度精查中...",
      progressDetail:
        batches.length > 1
          ? `当前文本较长（${Analyzer.countEffectiveChars(scoped.text).toLocaleString()} 字），已自动拆分为 ${batches.length} 批防超时。正在精查第 1/${batches.length} 批「${batches[0].title}」...`
          : ""
    };
    renderDeepAiCheckCard();

    const completedParts = [];
    try {
      for (let i = 0; i < batches.length; i++) {
        const b = batches[i];
        if (batches.length > 1) {
          btn.textContent = `⚡ 分批精查中 (${i + 1}/${batches.length})...`;
          state.lastDeepCheck.progressText = `分批精查 ${i + 1}/${batches.length}...`;
          state.lastDeepCheck.progressDetail = `正在精查第 ${i + 1}/${batches.length} 批「${b.title}」（已完成 ${i}/${batches.length} 批）...`;
          state.lastDeepCheck.content = completedParts.join("\n\n---\n\n");
          renderDeepAiCheckCard();
        }
        const prompt = buildDeepAiFlavorPrompt(b.title, b.text);
        const resp = await fetch("/api/llm-proxy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: cfg.provider,
            apiKey: cfg.apiKey,
            baseUrl: cfg.baseUrl,
            model: cfg.model,
            systemPrompt: prompt.systemPrompt,
            userPrompt: prompt.userPrompt,
            temperature: 0.4
          })
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${resp.status}`);
        }
        const partText = data.content || "(模型返回空内容)";
        completedParts.push(
          batches.length > 1 ? `## 批次 ${i + 1}/${batches.length}：${b.title}\n\n${partText}` : partText
        );
      }
      state.lastDeepCheck.status = "done";
      state.lastDeepCheck.progressText = "";
      state.lastDeepCheck.progressDetail = "";
      state.lastDeepCheck.content = completedParts.join("\n\n---\n\n");
      showToast(
        batches.length > 1
          ? `AI 深度语序精查完成（共 ${batches.length} 批已自动合并）`
          : "AI 深度语序与伪人感精查完成"
      );
    } catch (err) {
      if (completedParts.length > 0) {
        state.lastDeepCheck.status = "done";
        state.lastDeepCheck.progressText = "";
        state.lastDeepCheck.progressDetail = "";
        state.lastDeepCheck.content =
          completedParts.join("\n\n---\n\n") +
          `\n\n---\n\n> ⚠️ **第 ${completedParts.length + 1}/${batches.length} 批请求失败**：${err.message || "网络或接口错误"}（以上为已完成批次的精查结果）`;
        showToast(`已完成 ${completedParts.length}/${batches.length} 批，后续批次失败：${err.message}`);
      } else {
        state.lastDeepCheck.status = "error";
        state.lastDeepCheck.error = err.message || "网络或接口错误";
        showToast("深度精查失败：" + state.lastDeepCheck.error);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = "⚡ AI 深度语序精查";
      renderDeepAiCheckCard();
    }
  }

  // ==================== TAB 2: 读者视角审稿 ====================
  function renderPersonaGrid() {
    const grid = $("personaGrid");
    grid.innerHTML = Personas.READER_PERSONAS.map((p) => {
      const selected = state.selectedPersonaIds.has(p.id);
      return `
        <div class="persona-card ${selected ? "selected" : ""}" data-persona-id="${p.id}">
          <div class="persona-card-top">
            <span class="persona-name">${escapeHtml(p.name)}</span>
            <input type="checkbox" ${selected ? "checked" : ""} tabindex="-1" />
          </div>
          <span class="persona-tag" style="background:${p.badgeColor}">${escapeHtml(p.tag)}</span>
          <div class="persona-desc">${escapeHtml(p.summary)}</div>
        </div>
      `;
    }).join("");

    grid.querySelectorAll(".persona-card").forEach((card) => {
      card.addEventListener("click", () => {
        const id = card.dataset.personaId;
        if (state.selectedPersonaIds.has(id)) {
          if (state.selectedPersonaIds.size === 1) {
            showToast("请至少保留一位读者人设");
            return;
          }
          state.selectedPersonaIds.delete(id);
        } else {
          state.selectedPersonaIds.add(id);
        }
        renderPersonaGrid();
        refreshNoApiPrompt();
      });
    });
  }

  function renderTrapPills() {
    const box = $("trapPills");
    if (!box || !Personas.NEGATIVE_REVIEW_TRAPS) return;
    box.innerHTML = Personas.NEGATIVE_REVIEW_TRAPS.map((t) => {
      const active = state.selectedTrapIds.has(t.id);
      return `<button type="button" class="trap-pill ${active ? "active" : ""}" data-trap-id="${t.id}" title="${escapeHtml(t.promptHint)}">${escapeHtml(t.label)}</button>`;
    }).join("");
    box.querySelectorAll(".trap-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.trapId;
        if (state.selectedTrapIds.has(id)) state.selectedTrapIds.delete(id);
        else state.selectedTrapIds.add(id);
        renderTrapPills();
        refreshNoApiPrompt();
      });
    });
  }

  function getSelectedPersonas() {
    return Personas.READER_PERSONAS.filter((p) => state.selectedPersonaIds.has(p.id));
  }

  function refreshReviewView() {
    const scoped = getScopedData();
    $("reviewScopeLabel").textContent = scoped.title;
    $("reviewCharBadge").textContent = `${scoped.charCount.toLocaleString()} 字`;
    renderNoApiChapterPills();
    refreshNoApiPrompt();
  }

  function renderNoApiChapterPills() {
    const box = $("noApiChapterPills");
    if (!state.chapters.length) {
      box.innerHTML = "";
      return;
    }
    const pills = [];
    if (state.chapters.length > 1) {
      pills.push({ label: "全本合并", scope: "all" });
      pills.push({ label: "黄金前三章", scope: "first3" });
    }
    state.chapters.slice(0, 24).forEach((ch) => {
      pills.push({ label: ch.title.length > 14 ? ch.title.slice(0, 14) + "…" : ch.title, scope: ch.index });
    });

    box.innerHTML = pills
      .map(
        (p) =>
          `<button class="scope-pill ${state.scope === p.scope ? "active" : ""}" data-noapi-scope="${p.scope}">${escapeHtml(p.label)}</button>`
      )
      .join("");

    box.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        const raw = btn.dataset.noapiScope;
        state.scope = raw === "all" || raw === "first3" ? raw : Number(raw);
        renderChapterList();
        runCheckupAndRender();
        refreshReviewView();
      });
    });
  }

  function refreshNoApiPrompt() {
    const scoped = getScopedData();
    const out = $("noApiPromptOutput");
    if (!scoped.text) {
      out.value = "";
      return;
    }
    const extraFocus = $("extraFocusInput").value;
    out.value = Personas.buildNoApiPrompt(
      getSelectedPersonas(),
      scoped.title,
      scoped.text,
      extraFocus,
      Array.from(state.selectedTrapIds)
    );
  }

  function updateApiStatusPill() {
    const pill = $("apiStatusPill");
    if (!pill) return;
    const hasKey = Boolean($("apiKey") && $("apiKey").value.trim());
    pill.textContent = hasKey ? "已配置" : "未填 Key";
    pill.style.background = hasKey ? "#ecfdf5" : "#eef1f7";
    pill.style.color = hasKey ? "#047857" : "#646c79";
  }

  // API 配置本地持久化
  function loadApiConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem(API_CONFIG_KEY) || "{}");
      const provider = saved.provider || "deepseek";
      $("apiProvider").value = provider;
      $("apiModel").value = saved.model || PROVIDER_DEFAULTS[provider].model;
      $("apiBaseUrl").value = saved.baseUrl ?? PROVIDER_DEFAULTS[provider].baseUrl;
      $("apiKey").value = saved.apiKey || "";
    } catch (_) {
      $("apiProvider").value = "deepseek";
      $("apiModel").value = PROVIDER_DEFAULTS.deepseek.model;
      $("apiBaseUrl").value = PROVIDER_DEFAULTS.deepseek.baseUrl;
    }
    updateApiStatusPill();
  }

  function saveApiConfig() {
    const cfg = {
      provider: $("apiProvider").value,
      model: $("apiModel").value.trim(),
      baseUrl: $("apiBaseUrl").value.trim(),
      apiKey: $("apiKey").value.trim()
    };
    try {
      localStorage.setItem(API_CONFIG_KEY, JSON.stringify(cfg));
    } catch (_) {}
    updateApiStatusPill();
    return cfg;
  }

  function renderSimpleMarkdown(md) {
    // 安全转义 + 轻量化 Markdown 排版
    let html = escapeHtml(md || "");
    html = html.replace(/^###\s+(.+)$/gm, "<h4>$1</h4>");
    html = html.replace(/^##\s+(.+)$/gm, "<h3>$1</h3>");
    html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    return html;
  }

  function renderApiReviewCards() {
    const container = $("apiResultsContainer");
    const header = $("apiResultsHeader");
    if (!state.lastReviews.length) {
      header.classList.add("hidden");
      container.innerHTML = "";
      return;
    }
    header.classList.remove("hidden");
    container.innerHTML = state.lastReviews
      .map((item) => {
        let statusCls = "status-loading";
        let statusText = "审稿中...";
        if (item.status === "done") {
          statusCls = "status-done";
          statusText = "已完成";
        } else if (item.status === "error") {
          statusCls = "status-error";
          statusText = "请求失败";
        }

        const bodyHtml =
          item.status === "loading"
            ? `<div class="muted-small">正在以「${escapeHtml(item.persona.name)}」视角逐段阅读并定位毒点与节奏问题，请稍候...</div>`
            : item.status === "error"
            ? `<div style="color:#b91c1c">${escapeHtml(item.error)}</div>`
            : `<div class="review-body">${renderSimpleMarkdown(item.content)}</div>`;

        return `
          <article class="review-result-card">
            <div class="review-result-head">
              <div>
                <strong>${escapeHtml(item.persona.name)}</strong>
                <div class="muted-small">${escapeHtml(item.persona.tag)}</div>
              </div>
              <div class="btn-group">
                ${
                  item.status === "done"
                    ? `<button type="button" class="btn btn-ghost btn-xs rev-copy-one" data-rev-idx="${state.lastReviews.indexOf(item)}">复制</button>
                       <button type="button" class="btn btn-outline btn-xs rev-export-one" data-rev-idx="${state.lastReviews.indexOf(item)}">单独导出 (.md)</button>`
                    : ""
                }
                <span class="review-status ${statusCls}">${statusText}</span>
              </div>
            </div>
            ${bodyHtml}
          </article>
        `;
      })
      .join("");

    container.querySelectorAll(".rev-export-one").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.revIdx);
        const item = state.lastReviews[idx];
        if (!item || !item.content) return;
        const scoped = getScopedData();
        const md = [
          `# 读者视角审稿报告 — ${item.persona.name}`,
          "",
          `- **审稿范围**：${scoped.title}`,
          `- **读者人设**：${item.persona.name}（${item.persona.tag}）`,
          `- **生成时间**：${new Date().toLocaleString("zh-CN")}`,
          "",
          item.content
        ].join("\n");
        const safeName = item.persona.name.replace(/[\\/:*?"<>|]/g, "_");
        downloadTextFile(`读者审稿_${safeName}_${Date.now()}.md`, md);
        showToast(`已导出「${item.persona.name}」的审稿报告`);
      });
    });

    container.querySelectorAll(".rev-copy-one").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = Number(btn.dataset.revIdx);
        const item = state.lastReviews[idx];
        if (!item || !item.content) return;
        await copyToClipboard(item.content);
        showToast(`已复制「${item.persona.name}」的审稿意见`);
      });
    });
  }

  async function runApiParallelReview() {
    const scoped = getScopedData();
    if (!scoped.text) {
      showToast("请先在左侧导入或粘贴小说稿件");
      return;
    }
    const cfg = saveApiConfig();
    if (!cfg.apiKey) {
      showToast("请先填写你的 API Key（仅保存于本机）");
      $("apiKey").focus();
      return;
    }

    const selected = getSelectedPersonas();
    const extraFocus = $("extraFocusInput").value;
    const btn = $("btnRunApiReview");
    btn.disabled = true;
    btn.textContent = `并行审稿中 (${selected.length} 位读者)...`;

    state.lastReviews = selected.map((persona) => ({
      persona,
      status: "loading",
      content: "",
      error: ""
    }));
    renderApiReviewCards();

    await Promise.all(
      state.lastReviews.map(async (entry) => {
        const prompt = Personas.buildReviewPrompt(
          entry.persona,
          scoped.title,
          scoped.text,
          extraFocus,
          Array.from(state.selectedTrapIds)
        );
        try {
          const resp = await fetch("/api/llm-proxy", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              provider: cfg.provider,
              apiKey: cfg.apiKey,
              baseUrl: cfg.baseUrl,
              model: cfg.model,
              systemPrompt: prompt.systemPrompt,
              userPrompt: prompt.userPrompt,
              temperature: 0.7
            })
          });
          const data = await resp.json();
          if (!resp.ok || !data.ok) {
            throw new Error(data.error || `HTTP ${resp.status}`);
          }
          entry.status = "done";
          entry.content = data.content || "(模型返回空内容)";
        } catch (err) {
          entry.status = "error";
          entry.error = err.message || "网络或接口错误";
        }
        renderApiReviewCards();
      })
    );

    btn.disabled = false;
    btn.textContent = "🔄 重新发起多读者审稿";
    saveCurrentToHistory();
    showToast("读者视角审稿已完成并保存到历史记录");
  }

  // ==================== 自定义词库弹窗 ====================
  function renderLexiconModalTable() {
    const query = ($("lexiconSearch").value || "").trim().toLowerCase();
    const all = Lexicon.getAllLexiconWithStatus();
    const filtered = query
      ? all.filter(
          (i) =>
            i.term.toLowerCase().includes(query) ||
            (i.note || "").toLowerCase().includes(query)
        )
      : all;

    $("lexiconTable").innerHTML = filtered
      .map((item) => {
        const cat = Lexicon.CATEGORIES[item.category] || { label: item.category, color: "#4b5563", bg: "#f3f4f6" };
        return `
          <div class="lexicon-row ${item.enabled ? "" : "disabled"}">
            <div class="lexicon-row-left">
              <input type="checkbox" class="lex-toggle" data-id="${item.id}" ${item.enabled ? "checked" : ""} />
              <strong>${escapeHtml(item.term)}</strong>
              <span class="term-chip" style="padding:2px 7px;font-size:11.5px;background:${cat.bg};color:${cat.color}">${escapeHtml(cat.label)}</span>
              ${item.isRegex ? `<span class="pill-neutral">正则</span>` : ""}
              ${item.isCustom ? `<span class="pill-neutral">自定义</span>` : ""}
              <span class="muted-small">${escapeHtml(item.note || "")}</span>
            </div>
            <div>
              ${
                item.isCustom
                  ? `<button class="btn btn-ghost btn-xs lex-delete" data-id="${item.id}">删除</button>`
                  : ""
              }
            </div>
          </div>
        `;
      })
      .join("");

    $("lexiconTable").querySelectorAll(".lex-toggle").forEach((chk) => {
      chk.addEventListener("change", () => {
        Lexicon.toggleTermEnabled(chk.dataset.id);
        renderLexiconModalTable();
        runCheckupAndRender();
      });
    });

    $("lexiconTable").querySelectorAll(".lex-delete").forEach((btn) => {
      btn.addEventListener("click", () => {
        Lexicon.deleteCustomTerm(btn.dataset.id);
        renderLexiconModalTable();
        runCheckupAndRender();
        showToast("已删除自定义词条");
      });
    });
  }

  // ==================== 文件上传（支持单文件与批量多文件）与导出 ====================
  async function parseSingleFile(file) {
    const resp = await fetch("/api/parse-file", {
      method: "POST",
      headers: {
        "X-Filename": encodeURIComponent(file.name)
      },
      body: file
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      throw new Error(`${file.name}: ${data.error || "文件解析失败"}`);
    }
    return { filename: data.filename || file.name, text: (data.text || "").trim() };
  }

  function formatUploadedBlocks(parsedList) {
    const chapterHeadingRe =
      /^(?:#{1,3}\s+.+|(?:第[零一二三四五六七八九十百千万两0-9]{1,8}[章节回卷集部]|[序楔引尾]章|楔子|引子|尾声|番外|Chapter\s+\d+)(?:[\s：:·\-—._].*)?)$/i;

    return parsedList
      .map((item) => {
        const firstLine = (item.text.split(/\r?\n/)[0] || "").trim();
        if (firstLine.length > 0 && firstLine.length <= 48 && chapterHeadingRe.test(firstLine)) {
          return item.text;
        }
        const stem = item.filename.replace(/\.[^.]+$/, "");
        return `# ${stem}\n\n${item.text}`;
      })
      .join("\n\n");
  }

  function chineseNumToInt(raw) {
    const s = String(raw || "").trim();
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    const map = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    const unit = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
    let total = 0;
    let cur = 0;
    let hasDigit = false;
    for (const ch of s) {
      if (ch in map) {
        cur = map[ch];
        hasDigit = true;
      } else if (ch in unit) {
        const u = unit[ch];
        total += (cur || (u === 10 && !hasDigit ? 1 : 0)) * u;
        cur = 0;
        hasDigit = true;
      }
    }
    return hasDigit ? total + cur : null;
  }

  function normalizeChapterKey(title) {
    const t = String(title || "").trim();
    const mCn = t.match(/^第\s*([零〇一二两三四五六七八九十百千万0-9]{1,8})\s*[章节回集]/);
    if (mCn) {
      const n = chineseNumToInt(mCn[1]);
      if (n !== null) return `num:${n}`;
    }
    const mEn = t.match(/^chapter\s*(\d+)/i);
    if (mEn) return `num:${parseInt(mEn[1], 10)}`;
    return `title:${t.replace(/[\s：:·\-—._]/g, "").toLowerCase()}`;
  }

  function mergeIntoCurrentManuscript(addedBlock) {
    const incoming = Analyzer.splitChapters(addedBlock);
    if (!incoming.length) return { updated: [], added: [] };

    const merged = state.chapters.map((c) => ({ ...c }));
    const keyToIdx = new Map();
    merged.forEach((c, idx) => {
      const k = normalizeChapterKey(c.title);
      if (!keyToIdx.has(k)) keyToIdx.set(k, idx);
    });

    const updated = [];
    const added = [];
    for (const ch of incoming) {
      const k = normalizeChapterKey(ch.title);
      if (keyToIdx.has(k)) {
        const idx = keyToIdx.get(k);
        merged[idx] = { ...ch, index: idx };
        updated.push(ch.title);
      } else {
        const idx = merged.length;
        merged.push({ ...ch, index: idx });
        keyToIdx.set(k, idx);
        added.push(ch.title);
      }
    }

    state.chapters = merged.map((c, idx) => ({ ...c, index: idx }));
    state.rawText = state.chapters.map((c) => `# ${c.title}\n\n${c.content}`).join("\n\n");
    state.lastAnalysis = null;
    state.hasRunCheckup = false;
    state.hasRunEditorPrecheck = false;
    state.editorPrecheck = null;
    renderChapterList();
    renderCheckupStage();
    refreshReviewView();
    refreshEditorView();
    saveCurrentToHistory();
    return { updated, added };
  }

  async function handleFilesUpload(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;

    // 按文件名自然数字排序（保证 第1章、第2章、第10章 顺序正确）
    files.sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));

    try {
      if (files.length > 1) {
        showToast(`正在批量解析 ${files.length} 个文件...`);
      }
      const parsedList = [];
      const errors = [];
      for (const f of files) {
        try {
          const res = await parseSingleFile(f);
          if (res.text) parsedList.push(res);
        } catch (err) {
          errors.push(err.message);
        }
      }

      if (!parsedList.length) {
        throw new Error(errors.join("；") || "所有文件均解析失败");
      }

      const hasExisting = Boolean(state.rawText && state.chapters.length > 0);
      if (hasExisting) {
        // 智能合并：同章号/同标题自动原地覆盖更新，新章节自动追加到末尾（保留责编对话与大纲设定）
        const addedBlock = formatUploadedBlocks(parsedList);
        const { updated, added } = mergeIntoCurrentManuscript(addedBlock);
        const msgs = [];
        if (updated.length) {
          const sample = updated.slice(0, 2).join("、") + (updated.length > 2 ? " 等" : "");
          msgs.push(`已覆盖更新 ${updated.length} 章（${sample}）`);
        }
        if (added.length) {
          msgs.push(`追加 ${added.length} 章`);
        }
        showToast(`${msgs.join("，") || "已更新稿件"}，当前共 ${state.chapters.length} 章`);
      } else if (parsedList.length === 1) {
        loadManuscript(parsedList[0].filename, parsedList[0].text);
      } else {
        const merged = formatUploadedBlocks(parsedList);
        const batchName = `批量导入 ${parsedList.length} 个文件（${parsedList[0].filename} 等）`;
        loadManuscript(batchName, merged);
      }

      if (errors.length) {
        showToast(`部分文件解析失败（${errors.length} 个）`);
      }
    } catch (err) {
      showToast("上传失败：" + err.message);
    }
  }

  function downloadTextFile(filename, content) {
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
  }

  // ==================== 事件绑定初始化 ====================
  function initEvents() {
    // 顶部 Tab 切换
    document.querySelectorAll(".main-tab").forEach((tabBtn) => {
      tabBtn.addEventListener("click", () => {
        const target = tabBtn.dataset.tab;
        state.activeTab = target;
        document.querySelectorAll(".main-tab").forEach((b) => {
          b.classList.toggle("active", b === tabBtn);
          b.setAttribute("aria-selected", b === tabBtn ? "true" : "false");
        });
        $("tab-checkup").classList.toggle("active", target === "checkup");
        $("tab-review").classList.toggle("active", target === "review");
        if ($("tab-editor")) $("tab-editor").classList.toggle("active", target === "editor");
        if (target === "editor") refreshEditorView();
      });
    });

    // 拖拽与点击上传
    const dropZone = $("dropZone");
    const fileInput = $("fileInput");
    dropZone.addEventListener("click", () => fileInput.click());
    dropZone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") fileInput.click();
    });
    fileInput.addEventListener("change", () => {
      if (fileInput.files && fileInput.files.length > 0) {
        handleFilesUpload(fileInput.files);
        fileInput.value = "";
      }
    });
    ["dragenter", "dragover"].forEach((evt) => {
      dropZone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropZone.classList.add("dragover");
      });
    });
    ["dragleave", "drop"].forEach((evt) => {
      dropZone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropZone.classList.remove("dragover");
      });
    });
    dropZone.addEventListener("drop", (e) => {
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files.length > 0) handleFilesUpload(files);
    });

    // 粘贴文本
    $("btnTogglePaste").addEventListener("click", () => {
      $("pasteBox").classList.toggle("hidden");
    });
    $("btnApplyPaste").addEventListener("click", () => {
      const text = $("pasteTextarea").value.trim();
      if (!text) return;
      if (state.rawText && state.chapters.length > 0) {
        appendToCurrentManuscript(text, "粘贴片段");
        showToast(`已追加粘贴内容，当前共 ${state.chapters.length} 章`);
      } else {
        loadManuscript("手动粘贴稿件", text);
      }
      $("pasteTextarea").value = "";
      $("pasteBox").classList.add("hidden");
    });
    $("btnClearPaste").addEventListener("click", () => {
      $("pasteTextarea").value = "";
    });

    // 范围快捷按钮（全本 / 黄金前三章 / 单选与多选切换）
    $("scopeQuickBar").querySelectorAll(".scope-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const s = btn.dataset.scope;
        if (s === "toggleMulti") {
          state.multiSelectMode = !state.multiSelectMode;
          if (state.multiSelectMode) {
            // 进入多选模式：如果当前是全本，自动只先选中第 1 章方便你逐章勾选
            if (state.scope === "all") {
              state.scope = 0;
              state.selectedChapterIndices = new Set([0]);
            }
          } else {
            // 退出多选回到单选模式：自动选中当前已选章节中最靠前的一章
            const selIdxs = Array.from(getSelectedChapterIndexSet());
            state.scope = selIdxs.length ? Math.min(...selIdxs) : 0;
            state.selectedChapterIndices = new Set();
          }
        } else {
          state.multiSelectMode = false;
          state.selectedChapterIndices = new Set();
          state.scope = s;
        }
        renderChapterList();
        renderCheckupStage();
        refreshReviewView();
        refreshEditorView();
      });
    });

    // 手动开始检测 / 重新检测
    const triggerCheckup = () => {
      const scoped = getScopedData();
      if (!scoped.text) {
        showToast("请先在左侧导入或粘贴小说稿件");
        return;
      }
      state.hasRunCheckup = true;
      runCheckupAndRender();
      saveCurrentToHistory();
      showToast("AI 味体检已完成并存入历史记录");
    };
    const on = (id, evt, fn) => {
      const el = $(id);
      if (el) el.addEventListener(evt, fn);
    };
    on("btnStartCheckup", "click", triggerCheckup);
    on("btnRerunCheckup", "click", triggerCheckup);
    on("btnDeepAiCheck", "click", runDeepAiCheck);
    on("btnCopyDeepPrompt", "click", async () => {
      const scoped = getScopedData();
      if (!scoped.text) {
        showToast("请先导入小说稿件");
        return;
      }
      const p = buildDeepAiFlavorPrompt(scoped.title, scoped.text);
      await copyToClipboard(`【角色设定】\n${p.systemPrompt}\n\n${p.userPrompt}`);
      showToast("已复制逐句语序精查提示词！可直接粘贴给任意网页版 AI");
    });
    on("btnCopyDeepResult", "click", async () => {
      if (!state.lastDeepCheck || !state.lastDeepCheck.content) return;
      await copyToClipboard(state.lastDeepCheck.content);
      showToast("已复制 AI 深度精查报告");
    });
    on("btnExportDeepResult", "click", () => {
      if (!state.lastDeepCheck || !state.lastDeepCheck.content) return;
      const md = [
        `# AI 深度语义与语序去味精查报告 — ${state.lastDeepCheck.scopeTitle}`,
        `生成时间：${new Date().toLocaleString("zh-CN")}`,
        "",
        state.lastDeepCheck.content
      ].join("\n");
      downloadTextFile(`AI深度语序精查_${Date.now()}.md`, md);
      showToast("已导出 AI 深度精查报告");
    });

    // 历史记录弹窗（空值保护，防止旧缓存 HTML 导致后续事件中断）
    on("btnNewCheckup", "click", resetWorkspaceForNew);
    on("btnOpenHistory", "click", async () => {
      await fetchHistoryList();
      renderHistoryModal();
      $("historyModal").classList.remove("hidden");
    });
    on("btnCloseHistory", "click", () => {
      $("historyModal").classList.add("hidden");
    });
    on("historyModal", "click", (e) => {
      if (e.target === $("historyModal")) $("historyModal").classList.add("hidden");
    });
    on("btnClearAllHistory", "click", async () => {
      if (!state.historyItems.length) return;
      await fetch("/api/history", { method: "DELETE" });
      await fetchHistoryList();
      renderHistoryModal();
      showToast("已清空全部历史记录");
    });

    // Tab 1 高亮筛选
    $("highlightFilterBar").querySelectorAll('input[type="checkbox"][data-cat]').forEach((chk) => {
      chk.addEventListener("change", () => {
        state.highlightFilters[chk.dataset.cat] = chk.checked;
        if (state.lastAnalysis) renderHighlightedParagraphs(state.lastAnalysis);
      });
    });
    $("chkOnlyRiskPara").addEventListener("change", (e) => {
      state.highlightFilters.onlyRiskPara = e.target.checked;
      if (state.lastAnalysis) renderHighlightedParagraphs(state.lastAnalysis);
    });

    // 导出 & 复制体检报告 + 导出逐句修改建议报告
    $("btnExportReport").addEventListener("click", () => {
      if (!state.lastAnalysis) return;
      const scoped = getScopedData();
      const md = Analyzer.buildMarkdownReport(scoped.title, state.lastAnalysis);
      downloadTextFile(`AI味体检报告_${Date.now()}.md`, md);
      showToast("体检报告已导出");
    });
    const exportRevisionReport = () => {
      if (!state.lastAnalysis) return;
      const scoped = getScopedData();
      const md = Analyzer.buildRevisionAdviceReport(scoped.title, state.lastAnalysis);
      downloadTextFile(`去AI味修改建议报告_${Date.now()}.md`, md);
      showToast("逐句修改建议报告已导出");
    };
    on("btnExportRevisionReport", "click", exportRevisionReport);
    on("btnExportRevisionInline", "click", exportRevisionReport);
    $("btnCopyReport").addEventListener("click", async () => {
      if (!state.lastAnalysis) return;
      const scoped = getScopedData();
      const md = Analyzer.buildMarkdownReport(scoped.title, state.lastAnalysis);
      await copyToClipboard(md);
      showToast("已复制 Markdown 体检报告");
    });

    // Tab 2 模式切换
    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.reviewMode = btn.dataset.mode;
        document.querySelectorAll(".mode-btn").forEach((b) => b.classList.toggle("active", b === btn));
        $("panelApiMode").classList.toggle("hidden", state.reviewMode !== "api");
        $("panelNoApiMode").classList.toggle("hidden", state.reviewMode !== "noapi");
        if (state.reviewMode === "noapi") refreshNoApiPrompt();
      });
    });

    $("extraFocusInput").addEventListener("input", refreshNoApiPrompt);

    // API 配置交互
    $("apiProvider").addEventListener("change", () => {
      const p = $("apiProvider").value;
      const def = PROVIDER_DEFAULTS[p];
      if (def) {
        $("apiBaseUrl").value = def.baseUrl;
        $("apiModel").value = def.model;
      }
      saveApiConfig();
    });
    ["apiModel", "apiBaseUrl", "apiKey"].forEach((id) => {
      $(id).addEventListener("change", saveApiConfig);
      $(id).addEventListener("input", updateApiStatusPill);
    });
    $("btnToggleKey").addEventListener("click", () => {
      const input = $("apiKey");
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      $("btnToggleKey").textContent = show ? "隐藏" : "显示";
    });
    $("btnClearApiKey").addEventListener("click", () => {
      $("apiKey").value = "";
      saveApiConfig();
      showToast("已清除本地保存的 API Key");
    });
    $("btnRunApiReview").addEventListener("click", runApiParallelReview);

    // 导出全部审稿意见
    $("btnExportReviews").addEventListener("click", () => {
      const scoped = getScopedData();
      const parts = [
        `# 读者视角审稿汇总 — ${scoped.title}`,
        `生成时间：${new Date().toLocaleString("zh-CN")}`,
        ""
      ];
      for (const r of state.lastReviews) {
        parts.push(`## 【${r.persona.name}】（${r.persona.tag}）`, "", r.content || r.error || "", "");
      }
      downloadTextFile(`读者视角审稿_${Date.now()}.md`, parts.join("\n"));
      showToast("已导出全部审稿意见");
    });

    // 免 API 一键复制
    $("btnCopyPrompt").addEventListener("click", async () => {
      const text = $("noApiPromptOutput").value.trim();
      if (!text) {
        showToast("请先导入小说稿件");
        return;
      }
      await copyToClipboard(text);
      showToast("提示词已复制！可直接粘贴到任意网页版 AI");
    });

    // 词库管理弹窗
    $("btnOpenLexicon").addEventListener("click", () => {
      $("lexiconModal").classList.remove("hidden");
      renderLexiconModalTable();
    });
    $("btnCloseLexicon").addEventListener("click", () => {
      $("lexiconModal").classList.add("hidden");
    });
    $("lexiconModal").addEventListener("click", (e) => {
      if (e.target === $("lexiconModal")) $("lexiconModal").classList.add("hidden");
    });
    $("lexiconSearch").addEventListener("input", renderLexiconModalTable);
    $("addTermForm").addEventListener("submit", (e) => {
      e.preventDefault();
      try {
        Lexicon.addCustomTerm({
          term: $("newTermInput").value,
          category: $("newTermCategory").value,
          isRegex: $("newTermRegex").checked
        });
        $("newTermInput").value = "";
        $("newTermRegex").checked = false;
        renderLexiconModalTable();
        runCheckupAndRender();
        showToast("已添加自定义词条并刷新体检结果");
      } catch (err) {
        showToast("添加失败：" + err.message);
      }
    });
    $("btnResetLexicon").addEventListener("click", () => {
      Lexicon.resetLexicon();
      renderLexiconModalTable();
      runCheckupAndRender();
      showToast("已恢复默认词库");
    });

    // Tab 3: 大纲与设定导入（拖拽 / 选择文件 / 粘贴编辑 / 清空）
    const bindEditorDocSlot = (kind) => {
      const isOutline = kind === "outline";
      const label = isOutline ? "大纲" : "设定";
      const zone = $(isOutline ? "outlineDropZone" : "settingDropZone");
      const fileInput = $(isOutline ? "outlineFileInput" : "settingFileInput");
      const btnUp = $(isOutline ? "btnUploadOutline" : "btnUploadSetting");
      const btnPaste = $(isOutline ? "btnToggleOutlinePaste" : "btnToggleSettingPaste");
      const btnClear = $(isOutline ? "btnClearOutline" : "btnClearSetting");
      const ta = $(isOutline ? "outlineTextarea" : "settingTextarea");

      const applyFiles = async (fileList) => {
        const files = Array.from(fileList || []).filter(Boolean);
        if (!files.length) return;
        files.sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
        try {
          const parsed = [];
          for (const f of files) {
            const res = await parseSingleFile(f);
            if (res.text) parsed.push(res);
          }
          if (!parsed.length) throw new Error("未能读取到有效文本");
          const mergedText = parsed
            .map((p) => (parsed.length > 1 ? `【${p.filename}】\n${p.text}` : p.text))
            .join("\n\n");
          const mergedName =
            parsed.length === 1 ? parsed[0].filename : `${parsed[0].filename} 等 ${parsed.length} 个文件`;

          const textKey = isOutline ? "outlineText" : "settingText";
          const nameKey = isOutline ? "outlineName" : "settingName";
          if (state.editorDocs[textKey]) {
            state.editorDocs[textKey] = `${state.editorDocs[textKey].trim()}\n\n${mergedText}`;
            state.editorDocs[nameKey] = `${state.editorDocs[nameKey]} + ${mergedName}`;
          } else {
            state.editorDocs[textKey] = mergedText;
            state.editorDocs[nameKey] = mergedName;
          }
          if (ta) ta.value = state.editorDocs[textKey];
          renderEditorDocsUI();
          saveCurrentToHistory();
          showToast(`已导入${label}（${Analyzer.countEffectiveChars(state.editorDocs[textKey]).toLocaleString()} 字）`);
        } catch (err) {
          showToast(`导入${label}失败：` + err.message);
        }
      };

      if (btnUp && fileInput) btnUp.addEventListener("click", () => fileInput.click());
      if (fileInput) {
        fileInput.addEventListener("change", (e) => {
          applyFiles(e.target.files);
          fileInput.value = "";
        });
      }
      if (zone) {
        ["dragenter", "dragover"].forEach((ev) => {
          zone.addEventListener(ev, (e) => {
            e.preventDefault();
            e.stopPropagation();
            zone.classList.add("dragover");
          });
        });
        ["dragleave", "drop"].forEach((ev) => {
          zone.addEventListener(ev, (e) => {
            e.preventDefault();
            e.stopPropagation();
            zone.classList.remove("dragover");
          });
        });
        zone.addEventListener("drop", (e) => applyFiles(e.dataTransfer.files));
      }
      if (btnPaste && ta) {
        btnPaste.addEventListener("click", () => {
          ta.classList.toggle("hidden");
          if (!ta.classList.contains("hidden")) {
            ta.value = state.editorDocs[isOutline ? "outlineText" : "settingText"] || "";
            ta.focus();
          }
        });
      }
      if (ta) {
        ta.addEventListener("input", () => {
          const textKey = isOutline ? "outlineText" : "settingText";
          const nameKey = isOutline ? "outlineName" : "settingName";
          state.editorDocs[textKey] = ta.value;
          if (!state.editorDocs[nameKey] && ta.value.trim()) {
            state.editorDocs[nameKey] = `手动粘贴${label}`;
          }
          renderEditorDocsUI();
        });
        ta.addEventListener("blur", () => saveCurrentToHistory());
      }
      if (btnClear) {
        btnClear.addEventListener("click", () => {
          state.editorDocs[isOutline ? "outlineText" : "settingText"] = "";
          state.editorDocs[isOutline ? "outlineName" : "settingName"] = "";
          if (ta) {
            ta.value = "";
            ta.classList.add("hidden");
          }
          renderEditorDocsUI();
          saveCurrentToHistory();
          showToast(`已清空${label}`);
        });
      }
    };
    bindEditorDocSlot("outline");
    bindEditorDocSlot("setting");

    // Tab 3: 离线格式初筛手动开始 / 重新初筛
    const triggerEditorPrecheck = (isRerun) => {
      const scoped = getScopedData();
      if (!scoped.text) {
        showToast("请先在左侧导入或粘贴小说正文");
        return;
      }
      state.hasRunEditorPrecheck = true;
      refreshEditorView();
      showToast(isRerun ? "已重新完成离线格式初筛" : "已完成离线格式初筛");
    };
    on("btnStartEditorPrecheck", "click", () => triggerEditorPrecheck(false));
    on("btnRerunEditorPrecheck", "click", () => triggerEditorPrecheck(true));

    // Tab 3: AI 责编事件绑定
    const hasAnyEditorMaterial = () =>
      Boolean(
        getScopedData().text ||
          (state.editorDocs.outlineText || "").trim() ||
          (state.editorDocs.settingText || "").trim()
      );

    on("btnRunEditorEval", "click", () => {
      const scoped = getScopedData();
      if (!hasAnyEditorMaterial()) {
        showToast("请先导入大纲/设定，或在左侧导入小说正文");
        return;
      }
      const prompt = EditorKB.buildInitialEvalUserPrompt(
        state.selectedEditorId,
        state.editorDocs,
        Boolean(scoped.text)
      );
      const chatCard = $("editorChatBox");
      if (chatCard) chatCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
      sendEditorMessage(prompt);
    });
    on("btnCopyEditorPrompt", "click", async () => {
      const scoped = getScopedData();
      if (!hasAnyEditorMaterial()) {
        showToast("请先导入大纲/设定，或在左侧导入小说正文");
        return;
      }
      if (scoped.text && !state.editorPrecheck) refreshEditorView();
      const sys = EditorKB.buildEditorSystemPrompt(
        state.selectedEditorId,
        state.filename,
        scoped.title,
        scoped.text ? state.editorPrecheck : null,
        scoped.text,
        state.editorDocs
      );
      const userP = EditorKB.buildInitialEvalUserPrompt(
        state.selectedEditorId,
        state.editorDocs,
        Boolean(scoped.text)
      );
      await copyToClipboard(`${sys}\n\n---\n\n${userP}`);
      showToast("已复制完整责编审稿提示词");
    });
    on("btnSendEditorChat", "click", () => {
      const input = $("editorChatInput");
      const q = (input ? input.value : "").trim();
      if (!q) return;
      if (input) input.value = "";
      sendEditorMessage(q);
    });
    on("editorChatInput", "keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const q = e.target.value.trim();
        if (!q) return;
        e.target.value = "";
        sendEditorMessage(q);
      }
    });
    const chipsBox = $("editorQuickChips");
    if (chipsBox) {
      chipsBox.querySelectorAll(".chip-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const q = btn.dataset.q || "";
          if (!q) return;
          sendEditorMessage(q);
        });
      });
    }
    on("btnClearEditorChat", "click", () => {
      if (!state.editorMessages.length) return;
      state.editorMessages = [];
      renderEditorChatBox();
      saveCurrentToHistory();
      showToast("已清空当前责编对话");
    });
    on("btnExportEditorChat", "click", () => {
      if (!state.editorPrecheck && !state.editorMessages.length) {
        showToast("请先载入稿件或与责编对话后再导出");
        return;
      }
      const ed = EditorKB.resolveEditorPersona
        ? EditorKB.resolveEditorPersona(state.selectedEditorId)
        : EditorKB.EDITOR_PERSONAS.find((e) => e.id === state.selectedEditorId) || EditorKB.EDITOR_PERSONAS[0];
      const scoped = getScopedData();
      const lines = [
        `# AI 责编签约评估与改稿记录`,
        ``,
        `- 模拟责编：**${ed.name}**（${ed.platform} · ${ed.badge}）`,
        `- 稿件：《${state.filename || "未命名"}》 | 范围：${scoped.title}`,
        `- 导出时间：${new Date().toLocaleString()}`,
        ``
      ];
      if (state.editorPrecheck) {
        const pc = state.editorPrecheck;
        lines.push(`## 一、热门网文基准离线格式初筛`);
        lines.push(`- 综合签约潜力：**${pc.signingScore} / 100**（${pc.verdict}）`);
        pc.dimensions.forEach((d) => lines.push(`- ${d.label}：${d.score} / 100（${d.desc}）`));
        lines.push(``);
        if (pc.triggeredRejections.length) {
          lines.push(`### 潜在拒签雷区预警`);
          pc.triggeredRejections.forEach((r, i) => {
            lines.push(`${i + 1}. **${r.title}**：${r.evidence}`);
            lines.push(`   - 编辑常见原话：${r.editorQuote}`);
            lines.push(`   - 修改方向：${r.fixDirection}`);
          });
          lines.push(``);
        }
      }
      if (state.editorMessages.length) {
        lines.push(`## 二、责编一对一对话改稿记录`);
        lines.push(``);
        state.editorMessages.forEach((m) => {
          if (m.status === "loading") return;
          lines.push(`### ${m.role === "user" ? "✍️ 作者" : `📋 ${ed.name}`}`);
          lines.push(m.content || m.error || "");
          lines.push(``);
        });
      }
      downloadTextFile(`AI责编改稿_${ed.platform}_${Date.now()}.md`, lines.join("\n"));
      showToast("已导出责编审稿与对话记录");
    });
  }

  // ==================== Tab 3: AI 责编（签约预审 & 多轮对话） ====================
  function renderEditorDocsUI() {
    const updateOne = (kind) => {
      const isOutline = kind === "outline";
      const text = (state.editorDocs[isOutline ? "outlineText" : "settingText"] || "").trim();
      const name = state.editorDocs[isOutline ? "outlineName" : "settingName"] || "";
      const zone = $(isOutline ? "outlineDropZone" : "settingDropZone");
      const pill = $(isOutline ? "outlineStatusPill" : "settingStatusPill");
      const preview = $(isOutline ? "outlinePreview" : "settingPreview");
      const btnClear = $(isOutline ? "btnClearOutline" : "btnClearSetting");
      const chars = Analyzer.countEffectiveChars(text);
      if (zone) zone.classList.toggle("loaded", chars > 0);
      if (btnClear) btnClear.classList.toggle("hidden", chars === 0);
      if (pill) {
        pill.textContent = chars > 0 ? `已载入 · ${chars.toLocaleString()} 字` : "未导入";
      }
      if (preview) {
        if (chars > 0) {
          const snippet = text.replace(/\s+/g, " ").slice(0, 60);
          preview.textContent = `${name ? `[${name}] ` : ""}${snippet}${text.length > 60 ? "…" : ""}`;
        } else {
          preview.textContent = isOutline
            ? "可拖拽 .txt / .md / .docx 到此，或点右侧粘贴（责编会先读大纲再审正文）"
            : "支持同时拖入世界观/人物小传等多文件自动合并（总上下文支持 8 万字）";
        }
      }
    };
    updateOne("outline");
    updateOne("setting");
  }

  function renderEditorPersonaGrid() {
    const grid = $("editorPersonaGrid");
    if (!grid || !EditorKB) return;
    grid.innerHTML = EditorKB.EDITOR_PERSONAS.map((ed) => {
      const sel = state.selectedEditorId === ed.id;
      const chCls = ed.channel === "女频" ? "channel-female" : "channel-male";
      return `
        <div class="editor-persona-card ${sel ? "selected" : ""}" data-editor-id="${ed.id}">
          <div class="editor-persona-top">
            <span class="editor-persona-name">${escapeHtml(ed.name)}</span>
            <span class="editor-persona-badge ${chCls}">${escapeHtml(ed.badge)}</span>
          </div>
          <p class="editor-persona-summary">${escapeHtml(ed.summary)}</p>
        </div>
      `;
    }).join("");

    grid.querySelectorAll(".editor-persona-card").forEach((card) => {
      card.addEventListener("click", () => {
        const nextId = card.dataset.editorId;
        if (!nextId || nextId === state.selectedEditorId) return;
        state.selectedEditorId = nextId;
        renderEditorPersonaGrid();
        refreshEditorView();
        showToast(`已切换为「${EditorKB.EDITOR_PERSONAS.find((e) => e.id === nextId).name}」视角`);
      });
    });
  }

  function refreshEditorView() {
    if (!EditorKB) return;
    const scoped = getScopedData();
    const pill = $("editorScopePill");
    if (pill) {
      pill.textContent = scoped.text
        ? `当前范围：${scoped.title}（${scoped.charCount.toLocaleString()} 字）`
        : "当前范围：未载入";
    }
    const preBox = $("editorPrecheckBox");
    const preReady = $("editorPrecheckReady");
    const preReadyText = $("editorPrecheckReadyText");
    const emptyHint = $("editorEmptyHint");
    const hasDocs = Boolean(
      (state.editorDocs.outlineText || "").trim() || (state.editorDocs.settingText || "").trim()
    );
    if (!scoped.text) {
      state.editorPrecheck = null;
      if (preBox) preBox.classList.add("hidden");
      if (preReady) preReady.classList.add("hidden");
      if (emptyHint) emptyHint.classList.toggle("hidden", hasDocs);
      renderEditorChatBox();
      return;
    }
    if (emptyHint) emptyHint.classList.add("hidden");

    if (!state.hasRunEditorPrecheck) {
      state.editorPrecheck = null;
      if (preBox) preBox.classList.add("hidden");
      if (preReady) preReady.classList.remove("hidden");
      if (preReadyText) {
        preReadyText.textContent = `已载入「${scoped.title}」（${scoped.charCount.toLocaleString()} 字），点击右侧按钮可免费进行离线格式与 AI 红线初筛`;
      }
      renderEditorChatBox();
      return;
    }

    if (preReady) preReady.classList.add("hidden");
    if (preBox) preBox.classList.remove("hidden");

    const analysisForEd =
      state.lastAnalysis || Analyzer.analyzeText(scoped.text, Lexicon.getActiveLexicon());
    const targetChaps = scoped.chapters && scoped.chapters.length ? scoped.chapters : state.chapters;

    const pc = EditorKB.evaluateSigningReadiness(
      scoped.text,
      targetChaps,
      analysisForEd,
      state.selectedEditorId
    );
    state.editorPrecheck = pc;

    const scoreEl = $("editorSigningScore");
    if (scoreEl) {
      scoreEl.textContent = String(pc.signingScore);
      const circle = scoreEl.closest(".editor-score-circle");
      if (circle) {
        circle.classList.remove("lvl-mid", "lvl-high");
        if (pc.verdictLevel === "mid") circle.classList.add("lvl-mid");
        if (pc.verdictLevel === "high") circle.classList.add("lvl-high");
      }
    }
    const stamp = $("editorVerdictStamp");
    if (stamp) {
      stamp.textContent = pc.verdict;
      stamp.classList.remove("lvl-mid", "lvl-high");
      if (pc.verdictLevel === "mid") stamp.classList.add("lvl-mid");
      if (pc.verdictLevel === "high") stamp.classList.add("lvl-high");
    }
    const desc = $("editorPrecheckDesc");
    if (desc) {
      desc.textContent = `当前按【${pc.editor.platform}】审稿口径预估：段均 ${pc.metrics.paraMean} 字 · 对话占比 ${pc.metrics.dlgRatio}% · 情绪标点 ${pc.metrics.exclamQuestPer1k}/千字 · AI 味 ${pc.metrics.aiScore} 分`;
    }

    const barsEl = $("editorDimBars");
    if (barsEl) {
      barsEl.innerHTML = pc.dimensions
        .map((d) => {
          const cls = d.score < 55 ? "danger" : d.score < 72 ? "warn" : "";
          return `
            <div class="editor-dim-item">
              <div class="editor-dim-head">
                <span>${escapeHtml(d.label)}</span>
                <span>${d.score}</span>
              </div>
              <div class="editor-dim-track">
                <div class="editor-dim-fill ${cls}" style="width:${d.score}%"></div>
              </div>
              <div class="editor-dim-desc">${escapeHtml(d.desc)}</div>
            </div>
          `;
        })
        .join("");
    }

    const rejBox = $("editorRejectionsBox");
    const rejList = $("editorRejectionsList");
    if (rejBox && rejList) {
      if (!pc.triggeredRejections.length) {
        rejBox.classList.add("clean");
        rejBox.querySelector(".editor-rej-header").textContent =
          "✅ 离线预审暂未触发高频硬伤拒签雷区（可点击「发起责编正式内投评估」深挖剧情与卖点）";
        rejList.innerHTML = "";
      } else {
        rejBox.classList.remove("clean");
        rejBox.querySelector(".editor-rej-header").textContent =
          `⚠️ 离线捕捉到 ${pc.triggeredRejections.length} 项潜在拒签雷区（真实内投退稿对照）`;
        rejList.innerHTML = pc.triggeredRejections
          .map(
            (r) => `
          <div class="editor-rej-item">
            <div class="editor-rej-title">• ${escapeHtml(r.title)}（${escapeHtml(r.evidence)}）</div>
            <div class="editor-rej-quote">常见退稿原话：${escapeHtml(r.editorQuote)}</div>
            <div class="editor-rej-fix">改稿方向：${escapeHtml(r.fixDirection)}</div>
          </div>
        `
          )
          .join("");
      }
    }

    renderEditorChatBox();
  }

  function renderEditorChatBox() {
    const box = $("editorChatBox");
    if (!box || !EditorKB) return;
    if (!state.editorMessages.length) {
      box.innerHTML = `
        <div class="editor-chat-welcome">
          点击上方 <strong>「📋 发起责编正式内投评估」</strong> 获取模拟签约结论与拒签硬伤分析，或直接点击下方快捷问题 / 输入你想修改的卡点，与责编多轮对话改稿。
        </div>
      `;
      return;
    }
    const ed =
      EditorKB.EDITOR_PERSONAS.find((e) => e.id === state.selectedEditorId) ||
      EditorKB.EDITOR_PERSONAS[0];

    box.innerHTML = state.editorMessages
      .map((m, idx) => {
        const isUser = m.role === "user";
        const isErr = m.status === "error";
        const isLoad = m.status === "loading";
        const bodyHtml = isLoad
          ? `<span class="muted-small">⏳ ${escapeHtml(ed.name)}正在审阅稿件并整理改稿意见...</span>`
          : isErr
          ? escapeHtml(m.error || "请求失败")
          : isUser
          ? escapeHtml(m.content)
          : renderSimpleMarkdown(m.content || "");
        return `
          <div class="chat-msg ${isUser ? "user" : "assistant"} ${isErr ? "error" : ""}">
            <div class="chat-msg-meta">
              <span>${isUser ? "✍️ 作者" : `📋 ${escapeHtml(ed.name)}`}</span>
              ${
                !isUser && !isLoad && !isErr
                  ? `<button type="button" class="btn btn-ghost btn-sm btn-copy-chat" data-idx="${idx}" style="padding:1px 6px;font-size:11px;">复制</button>`
                  : ""
              }
            </div>
            <div class="chat-bubble">${bodyHtml}</div>
          </div>
        `;
      })
      .join("");

    box.querySelectorAll(".btn-copy-chat").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = state.editorMessages[Number(btn.dataset.idx)];
        if (item && item.content) {
          await copyToClipboard(item.content);
          showToast("已复制该条责编回复");
        }
      });
    });

    box.scrollTop = box.scrollHeight;
  }

  async function sendEditorMessage(userText) {
    if (state.editorLoading) {
      showToast("责编正在回复上一条消息，请稍候...");
      return;
    }
    const scoped = getScopedData();
    const hasDocs = Boolean(
      (state.editorDocs.outlineText || "").trim() || (state.editorDocs.settingText || "").trim()
    );
    if (!scoped.text && !hasDocs) {
      showToast("请先导入大纲/设定，或在左侧导入小说正文");
      return;
    }
    const cfg = saveApiConfig();
    if (!cfg.apiKey) {
      showToast("请先在左侧「API 接口配置」填写 API Key，或点击「复制审稿提示词」免费使用网页版 AI");
      const acc = $("sidebarApiDetails");
      if (acc) acc.open = true;
      return;
    }
    if (scoped.text && !state.editorPrecheck) refreshEditorView();

    const sysPrompt = EditorKB.buildEditorSystemPrompt(
      state.selectedEditorId,
      state.filename,
      scoped.title,
      scoped.text ? state.editorPrecheck : null,
      scoped.text,
      state.editorDocs
    );

    state.editorMessages.push({ role: "user", content: userText, status: "done", ts: Date.now() });
    const historyPayload = state.editorMessages
      .filter((m) => m.status === "done" && m.content)
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    const assistantSlot = { role: "assistant", content: "", status: "loading", error: "", ts: Date.now() };
    state.editorMessages.push(assistantSlot);
    state.editorLoading = true;
    renderEditorChatBox();

    try {
      const resp = await fetch("/api/llm-proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: cfg.provider,
          baseUrl: cfg.baseUrl,
          apiKey: cfg.apiKey,
          model: cfg.model,
          systemPrompt: sysPrompt,
          messages: historyPayload,
          temperature: 0.65
        })
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      assistantSlot.status = "done";
      assistantSlot.content = data.content || "（模型未返回内容）";
      saveCurrentToHistory();
    } catch (err) {
      assistantSlot.status = "error";
      assistantSlot.error = err.message || "请求失败";
    } finally {
      state.editorLoading = false;
      renderEditorChatBox();
    }
  }

  // 启动初始化
  loadApiConfig();
  renderPersonaGrid();
  renderTrapPills();
  renderEditorPersonaGrid();
  initEvents();
  fetchHistoryList();
})();
