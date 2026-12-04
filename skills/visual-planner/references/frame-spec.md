# 逐帧方案结构（plan.json）

```json
{
  "concept": {
    "audience": "25–35 岁通勤上班族",
    "mood": "干净、克制、可信",
    "palette": {"primary": "#2F5D50", "secondary": "#E8DCC8", "background": "#F5F2EC"},
    "lighting": "左侧自然窗光 + 右侧补光，柔和长投影",
    "lens": "85mm 平视，场景图 35mm",
    "grid": "左文右物，文案区占 35%"
  },
  "frames": [
    {
      "asset_id": "main-01",
      "purpose": "白底主图",
      "objective": "一眼认出是保温杯",
      "layout": "居中直立，占画面 60%，四周留白",
      "camera": "85mm，平视微俯 10°",
      "product_pose": "直立，杯盖闭合，logo 朝前",
      "background": "#FFFFFF 纯白，极浅投影",
      "light": "柔光箱左上，右侧补光",
      "props": [],
      "text_overlay": "无（后期叠）",
      "evidence": "实拍图 1：正面",
      "positive_prompt": "…",
      "negative_prompt": "文字，水印，logo，畸形，多余配件，塑料感",
      "width": 1200,
      "height": 1200,
      "workflow": "qwen-image-2.1-文生图",
      "seed_policy": "固定 seed 便于微调"
    }
  ]
}
```

## 字段要点

- `asset_id`：`main-01` … `detail-05`，后面质检和交付都靠它对号。
- `objective`：一句话，超过一句就说明这帧该拆。
- `text_overlay`：文案单独放这里，**不要写进 positive_prompt**。
- `evidence`：指向商品分析里的具体事实或实拍图编号，保证画面有依据。
- `seed_policy`：写 `fixed:123456` 或 `random`。要微调就固定，要挑版就随机。
- `workflow`：必须来自当前实例可用列表，不确定就留空让执行环节选。

## 常见拆帧判断

| 情况 | 处理 |
|---|---|
| 一张图想同时说「容量大」和「不漏水」 | 拆两帧 |
| 想在一张图里放 6 个卖点 | 最多 2 个，其余进详情页 |
| 详情页某屏只有一句口号、没有证据 | 合并到相邻屏，别占一屏 |
| 主图 05 和详情最后一屏都在放配件 | 保留一处，另一处换场景 |
