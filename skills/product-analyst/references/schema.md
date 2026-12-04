# 商品分析 JSON 字段说明

```json
{
  "product_identity": {
    "name": "商品全名（与商品页一致）",
    "category": "品类，用于定画面调性",
    "sku": ["颜色/规格列表"],
    "price_band": "价格带，只影响质感调性，不写进画面"
  },
  "verified_facts": [
    {"fact": "容量 480ml", "evidence": "参数表第 2 行"}
  ],
  "unknowns": ["瓶身高度未提供"],
  "target_audience": {
    "who": "25–35 岁通勤上班族",
    "scene": "办公室/通勤包",
    "budget": "80–150 元"
  },
  "purchase_motivations": [
    {"motivation": "放包里不漏水", "proof": "杯盖硅胶圈实拍图"}
  ],
  "evidence_backed_selling_points": [
    {
      "point": "单手弹盖，通勤路上能喝",
      "evidence": "按钮结构实拍",
      "visual_proof": "拇指按压瞬间的侧拍特写"
    }
  ],
  "objections_and_answers": [
    {
      "objection": "会不会漏水",
      "answer": "杯盖内置食品级硅胶密封圈，倒置 30 分钟不渗（用户实测）",
      "where_to_show": "详情第 2 屏"
    }
  ],
  "claims_to_avoid": ["绝对保温 24 小时", "医用级（无检测报告）"],
  "recommended_visual_proofs": ["杯口卷边微距", "倒置不漏水演示", "放入通勤包场景"]
}
```

## 写的时候注意

- `evidence` 要具体到「参数表/实拍第几张/用户原话」，不要写「资料显示」。
- `unknowns` 宁可长一点：它决定哪些文案不能写。
- `visual_proof` 是给策划用的：一个卖点配一个「能拍出来或能生成出来」的画面。
- `claims_to_avoid` 会被后续质检直接引用，写具体句子而不是「注意合规」。
- 价格、销量、排名、认证类字段一律放 `unknowns`，等用户提供再补。
