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
};

window.WFFamily = WFFamily;
