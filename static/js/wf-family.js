/* 工作流按「模型系列」分组：设置页各参数面板与创作区的工作流下拉共用同一套分类。
   认不出型号时退回底模文件名当组名，再认不出就归「其他」。
   新增模型只要在对应 kind 的表里加一行（顺序即展示顺序）。 */
const WFFamily = {
  TABLES: {
    image: [
      { key: "qwen-viggle", label: "Qwen-Image 2.1 Viggle", test: /viggle/i },
      { key: "qwen", label: "Qwen-Image 2.1", test: /qwen[-_ ]?image/i },
      { key: "krea", label: "Krea2", test: /krea/i },
      { key: "zimage", label: "Z-Image", test: /z[-_ ]?image/i },
      { key: "sd15", label: "SD 1.5", test: /(^|[^a-z])sd[-_ ]?1[._]?5/i },
      { key: "seedvr", label: "SeedVR2", test: /seedvr/i },
      { key: "wan", label: "Wan 2.2", test: /wan[-_ ]?2/i },
    ],
    video: [
      { key: "minimax", label: "MiniMax H3", test: /minimax/i },
      { key: "fasth3", label: "FastH3", test: /fasth3|fastvideo/i },
      { key: "wan", label: "Wan 2.2", test: /wan[-_ ]?2/i },
      { key: "seedvr", label: "SeedVR2", test: /seedvr/i },
    ],
    audio: [
      { key: "clone", label: "Breeze TTS · 声音克隆", test: /clone|克隆/i },
      { key: "design", label: "Breeze TTS · 声音设计", test: /design|设计/i },
    ],
    llm: [
      { key: "deepseek", label: "DeepSeek", test: /deepseek/i },
      { key: "qwen", label: "Qwen3-VL", test: /qwen/i },
      { key: "gemma", label: "Gemma", test: /gemma/i },
    ],
  },

  table(kind) {
    return this.TABLES[kind] || this.TABLES.image;
  },

  familyOf(wf = {}) {
    const kind = wf.kind || "image";
    const table = this.table(kind);
    const pool = `${wf.name || ""} ${wf.model || ""} ${wf.id || ""}`;
    const index = table.findIndex((fam) => fam.test.test(pool));
    if (index >= 0) return { key: table[index].key, label: table[index].label, order: index };
    // 名称里认不出型号：用底模文件名兜底当组名（同一底模自然归一组）
    const base = (String(wf.model || "").split(/[\\/]/).pop() || "").replace(/\.(safetensors|ckpt|pt|bin|gguf)$/i, "");
    return { key: base || "other", label: base || "其他模型", order: table.length + 1 };
  },

  /* 返回 [{key,label,order,items}]，顺序即分类表顺序 */
  groups(list = []) {
    const map = new Map();
    list.forEach((wf) => {
      const fam = this.familyOf(wf);
      if (!map.has(fam.key)) map.set(fam.key, { ...fam, items: [] });
      map.get(fam.key).items.push(wf);
    });
    return [...map.values()].sort((a, b) => a.order - b.order);
  },

  /* ---------- 每次生成可调的专属参数（工作流里的 run_fields：滑杆 / 开关） ---------- */
  runFields(wf) {
    return Array.isArray(wf?.run_fields) ? wf.run_fields : [];
  },

  runField(wf, key) {
    return this.runFields(wf).find((field) => field.key === key) || null;
  },

  /* 参数值兜底：没传 / 空 → 用 default；数字限幅；开关转布尔 */
  runValue(field, value) {
    if (!field) return value;
    if (value === undefined || value === null || value === "") return field.default;
    if (field.type === "switch") {
      if (typeof value === "string") {
        return ["1", "true", "on", "yes", "开", "开启"].includes(value.trim().toLowerCase());
      }
      return !!value;
    }
    const num = Number(value);
    if (!Number.isFinite(num)) return Number(field.default) || 0;
    const min = field.min != null ? Number(field.min) : -Infinity;
    const max = field.max != null ? Number(field.max) : Infinity;
    return Math.min(max, Math.max(min, num));
  },

  runText(field, value) {
    const v = this.runValue(field, value);
    if (field.type === "switch") return v ? "开" : "关";
    if (Number(v) === 0 && field.zero) return field.zero;
    const digits = field.digits != null ? Number(field.digits) : 0;
    const text = Number(v).toFixed(digits);
    return field.unit === "MP" ? `${text}MP` : `${text}${field.unit ? ` ${field.unit}` : ""}`;
  },

  /* 一行摘要：给创作台 / 画布节点的参数标签用，例如「1.0MP · 整段 · Turbo · 原声」 */
  runSummary(wf, params) {
    const p = params || {};
    return this.runFields(wf).map((field) => {
      const v = this.runValue(field, p[field.key]);
      if (field.type === "switch") return v ? (field.short || field.label) : "";
      if (Number(v) === 0 && field.zero) return field.zero;
      if (field.key === "preview_seconds") return `前 ${Number(v)} 秒`;
      return this.runText(field, v);
    }).filter(Boolean).join(" · ");
  },

  /* 渲染滑杆 / 开关字段；prefix 用来区分创作台（run_）与画布（cvRun_）的 input id */
  runHtml(fields, params = {}, prefix = "run_") {
    return (fields || []).map((field) => {
      const v = this.runValue(field, params[field.key]);
      if (field.type === "switch") {
        return `
          <div class="field run-switch">
            <div class="field-row">
              <label>${escapeHtml(field.label)}</label>
              <button type="button" class="switch" role="switch" aria-checked="${v ? "true" : "false"}"
                      data-run-key="${escapeHtml(field.key)}"><span></span></button>
            </div>
            ${field.hint ? `<p class="hint">${escapeHtml(field.hint)}</p>` : ""}
          </div>`;
      }
      const min = field.min ?? 0;
      // 当前值比默认上限大（比如存过更长的处理秒数）时，滑块上限跟着扩，不然拖不回原值
      const max = Math.max(Number(field.max ?? 100), Number(v));
      const step = field.step ?? 1;
      return `
        <div class="field">
          <label>${escapeHtml(field.label)}${field.hint ? ` <small>${escapeHtml(field.hint)}</small>` : ""}</label>
          <div class="range-row">
            <input type="range" id="${escapeHtml(prefix)}${escapeHtml(field.key)}"
                   data-run-key="${escapeHtml(field.key)}"
                   min="${min}" max="${max}" step="${step}" value="${v}">
            <output>${escapeHtml(this.runText(field, v))}</output>
          </div>
        </div>`;
    }).join("");
  },
};

window.WFFamily = WFFamily;
