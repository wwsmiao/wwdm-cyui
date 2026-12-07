# MiniMax H3 提示词结构（必读）

H3 不认「一段自然语言描述」，它认**固定字段结构**。字段名、顺序、标签写错，效果直接掉档。

> **强制前置：** 每一镜的视频提示词都要先经提示词技能处理，再交给视频节点。
> 在画布上建一个提示词节点跑一遍，把它的输出原样当视频提示词：
>
> ```
> create_gen_node({ kind: "prompt", workflow_id: "llm-qwen3vl-提示词",
>                   prompt: "<镜头意图：主体动作 / 表情视线 / 景别运镜 / 光线 / 环境声 / 有无台词>",
>                   image_url: <这一镜首帧图或角色定妆图> })
> submit_generation({ node_id })   // 返回 text 就是结构化提示词
> ```
>
> 给它的 prompt 里不写字段名，只写内容意图；结构化包装由这一步完成。拿到 text 后**不要改写**，
> 直接 `create_gen_node({ kind:"video", workflow_id:"minimax-h3-...", prompt: text, ... })`。
> **第二步（必做）：再走一遍内置「minimax-h3提示词润色」。**
> 拿到结构化文本后，不要直接拿去生成，先对视频节点执行：
>
> ```
> optimize_prompt({ function: "minimax", node_id: "<视频节点 id>" })
> ```
>
> 它会把该节点挂着的参考图（首帧 / 定妆 / 场景）一起送进提示词模型，按设置里的
> 「MiniMax H3 视频提示词」模版重写，并**自动写回该节点提示词**；返回的 `prompt` 就是最终要用的版本。
>
> - 顺序不能反：**先结构化（①），再润色（②）**，润色结果直接提交
> - 结构化那份留在 `H3 镜NN` 节点里当档案，追溯 / 改稿用；润色版写在视频节点上
> - 想调润色风格就改 设置 → 提示词参数 → 「MiniMax H3 视频提示词」模版的 system/user
> - 润色失败（Key 没配 / 工作流不可用 / 超时）才退回结构化原文，并在汇报里写明「这条没润色」
> - 只有用户明确说不要润色，才在 `submit_generation` 传 `skip_polish: true`

本文件是执行版；逐字规范见同目录 `h3-base-en.txt`（T2VA/I2VA/FL2VA/L2VA）和 `h3-ref-en.txt`（多参考），拿不准再读原文。

## 一、先按模式选结构

| 镜头模式 | H3 任务类型 | 用哪套结构 |
|---|---|---|
| 首帧生视频 | I2VA | 第一行 Picture 指令 + 三字段 |
| 首尾帧生视频 | FL2VA | 第一行两图对齐指令 + 三字段 |
| 尾帧生视频 | L2VA | 第一行尾帧对齐指令 + 三字段 |
| 文生视频 | T2VA | 三字段（无第一行） |
| 多参考生视频 | Ref2VA | 六段式 |

**正文一律英文**；台词、歌词、画面里出现的文字保留原语言（中文台词写进 `<d>[Chinese] …</d>`）。

## 二、基础模式：三段式

```
[仅 I2VA/FL2VA/L2VA 需要的第一行]

integrated_multimodal_description: [Shot 1] <风格>，<构图与主体> … [Shot 2] At 00:03.500, the camera cuts to …

overall_soundscape: <1–4 句环境声与动作声>

non_diegetic_music: <1–3 句配乐，或 N/A>
```

三个字段一个都不能少；没有配乐就写 `N/A`。

### 2.1 第一行指令（逐字照抄，只改时间）

**I2VA（首帧）**

```
For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.
```

> 第一行必须**逐字**是上面这句，以 `For the target video` 开头。用 `Picture: …` 或 `[Shot 1] …` 开头都不算对齐指令，
> 模型会当普通描述处理（动作容易飘、首帧不被锁定）。校验方法：拿到提示词先看第一行开头四个词是不是 `For the target video`。

**FL2VA（首尾帧）**

```
How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot N) aligns with the S.SS-second mark of the target video.
```

**L2VA（尾帧）**

```
How the reference pictures align with the target video — <Picture 1> (from [Shot N]) aligns with the S.SS-second mark of the target video.
```

`S.SS` = 实际时长，两位小数（5 秒 → `5.00`）。第一行之后空一行再写字段。

### 2.2 integrated_multimodal_description

沿时间轴写：画面风格、构图、主体外观与位置、环境与道具、动作与反应、切镜、说话人、台词、同步的现场声。

开头第一句先定风格与初始构图：

```
[Shot 1] Live-action, cinematic, a medium-wide shot frames …
```

常用风格词：`Cinematic`、`live-action`、`2D-animated`、`3D CG`、`claymation`、`watercolor`、`vintage film`。首帧任务从参考图取风格，T2VA 从用户描述取。

### 2.3 切镜

第一镜**不写时间**；后续镜用递增的 `At MM:SS.mmm`，且必须落在总时长内：

```
[Shot 2] At 00:03.500, the camera cuts to …
```

切镜词：`the camera cuts to` / `the shot cuts to` / `the shot transitions to` / `the shot changes to` / `the shot switches to`。
只是景别或轻微角度变化，用运镜解决，不要切。

### 2.4 运镜：类型 + 幅度 + 速度

| 维度 | 可用词 |
|---|---|
| 类型 | Zoom In/Out、Push In/Pull Out、Pan Left/Right、Truck Left/Right、Tilt Up/Down、Pedestal Up/Down、Arc Shot、Tracking Shot、Static Shot、Shake Slightly/Strongly、POV、Roll Clockwise/Counterclockwise |
| 幅度 | with small amplitude / with large amplitude（中等可省） |
| 速度 | at slow speed / at fast speed（常速可省） |

写成自然句，不要堆标签：

```
The camera pushes in with small amplitude at slow speed toward the folded letter in her hands.
```

### 2.5 说话人与台词

- 说话人用稳定 id `(S1)`、`(S2)`，跨镜不变；合唱/合说用 `(S1,S2)`；不出声的角色不给 id。
- 首次出现时补足身份信息：年龄、性别、是否在画、音色、语速、口音。
- 台词只放在 `<d>` 里，`<d>` 内**只允许**语言标签 + 原文，逐字保留，不翻译不改写。
- 说话人的身份描述、id、动作、语气放在 `<d>` 外面。

```
The young woman with a quiet, breathy voice (S1) says: <d>[Chinese] 你醒醒！</d>
```

- 旁白用固定短语 `says in an off-screen voiceover`，并紧跟一句「嘴唇紧闭」：

```
The man (S1) says in an off-screen voiceover: <d>[Chinese] 我还记得那条路。</d> while his lips remain completely closed.
```

- 台词跨切镜：两段都加 `<scenetrans>` 并说明声音延续；被结尾截断用 `<cutoff>`。

### 2.6 画面文字

屏幕上真实可见的招牌/字幕/霓虹，用英文双引号包住，原文保留：

```
A red neon sign reading "营业中" glows above the doorway.
```

### 2.7 overall_soundscape

1–4 句英文，一段连续文字，写**整条片**的环境声、动作声、非语言人声（风、雨、车流、脚步、布料、撞击、呼吸、笑、喘）。
台词、演唱、现场音乐已在正文里，不要重复。全片静音才写 `N/A`。

```
overall_soundscape: Steady rain taps against the café windows while low room ambience continues underneath. The entrance bell rings once, followed by wet footsteps and the soft scrape of a chair.
```

### 2.8 non_diegetic_music

1–3 句英文，只写角色听不到、观众能听到的配乐：乐器、速度、节奏、强弱变化。**不要写情绪形容词**，不要解释配乐作用。
角色能听到的音乐（收音机、手机、现场演奏）属于现场声，写进正文。没有就写 `N/A`。

```
non_diegetic_music: Sparse piano notes at a slow tempo, joined by sustained low strings that gradually increase in volume before fading out.
```

## 三、多参考模式：六段式（Ref2VA）

```
subject_definitions:
<Subject 1> is …
<Picture 1> is …
<Audio 1> is …

summary:
[reference generation + …] …

retention_analysis:
<Subject 1> (appears in [Shot 1], [Shot 3]): fully_preserved - …
<Audio 1>: reference - …

detailed_description:
<一两句定风格>
[Shot 1] …
[Shot 2] At 00:03.000, …
overall_soundscape: …
non_diegetic_music: …
```

### 3.1 四类标签

| 标签 | 用途 |
|---|---|
| `<Subject N>` | 可复用的可见内容：人或物、场景、服装道具、风格动作表情 |
| `<Picture N>` | 图片本身当首帧/关键帧/尾帧/构图锚点时才单独定义 |
| `<Video N>` | 原视频剪辑、续写、或提供运镜/节奏/时间结构 |
| `<Audio N>` | 音频复制或参考（音色、BGM 风格、节奏、台词） |

标签一旦定义，六段里含义不许变。图片只用来定义人物/场景/服装/风格时，**不要**单独写 `<Picture N>` 段，写在对应 `<Subject N>` 里即可。

```
<Subject 1> is the young woman in <Picture 1>, with long dark hair, a blue cardigan, and a thin silver necklace.
```

### 3.2 summary 的任务类型前缀

方括号里写类型，多个用 ` + ` 连接，不重复：

`keyframe completion` / `reference generation` / `video editing` / `video continuation` / `audio reuse` / `audio reference`

短剧多参考最常见的是 `[reference generation]`；如果有图当了首帧，写 `[reference generation + keyframe completion]`。

### 3.3 retention_analysis 标记

| 标记 | 含义 |
|---|---|
| `fully_preserved` | 定义的作用完整保留 |
| `partially_preserved` | 还在用，但部分特征被改 |
| `attribute_transfer` | 特征转移到另一个主体 |
| `weak_reference` | 只保留风格/类别/构图的大致相似 |

音频用：`fully_copy` / `partially_copy` / `reference` / `weak_reference`。

格式：`<Subject 1> (appears in [Shot 1], [Shot 3]): fully_preserved - …`

### 3.4 detailed_description

- 正文英文；台词/歌词/画面文字保留原语言。
- 风格在 `[Shot 1]` **之前**用一两句交代（区别于基础模式）。
- 切镜、运镜、说话人、`<d>`、`<scenetrans>`、`<cutoff>` 规则与基础模式一致。
- 生成任务一般 350–500 英文词；台词密集时优先保证台词完整，不硬凑字数。
- 主体第一次出现时，写清引用了什么特征、画面位置、当前动作；后面只复用标签，不重复定义。

```
[Shot 1] A medium shot establishes <Subject 1> … <Subject 3> (S1) sits on the sofa holding a cookie …
```

## 四、短剧实战示例（镜 06 · 首帧生视频 · 5 秒）

首帧图 = `shot-06-first`（864×1536，少年躺草丛睁眼）。

```
For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.

integrated_multimodal_description: [Shot 1] Live-action, cinematic, a low-angle close shot frames the young man shown in <Picture 1> lying in dry grass beside a mountain path at dusk, preserving his face, short black hair, blood-stained white cloth wrapped around his forehead, and the blue-and-white school jacket. His chest rises slowly; his eyelids flutter open and his gaze drifts toward the upper right of the frame. The camera holds a static shot at slow speed as his right hand presses into the soil and his shoulder lifts a little. Warm orange rim light from the low sun traces the grass blades and the edge of his jaw.

overall_soundscape: Dry wind moves through the grass while distant birds call once or twice. Fabric rustles against the soil as he shifts his weight, and his breathing is shallow and uneven.

non_diegetic_music: A single sustained low string note at a slow tempo, fading in under the wind and holding without swell.
```

注意：这段里没有台词（他还没说话），所以不需要 `(S1)`；如果这一镜有台词，必须按 2.5 加 id 和 `<d>`。

## 五、常见错误

| 错误 | 后果 | 正确做法 |
|---|---|---|
| 只写一段自然语言，没有字段名 | H3 当成弱描述，画面散 | 三段式必写 `integrated_multimodal_description:` 等字段 |
| 首帧任务漏掉第一行 Picture 指令 | 首帧不被严格参考，人物漂 | 逐字照抄 2.1 的 I2VA 第一行 |
| 第一镜写了 `At 00:00.000` | 格式不符 | 第一镜不带时间 |
| 切镜时间超出总时长 | 时间轴错乱 | 最后一个切点 < 时长 |
| 台词写在字段外面 | 不生成对白 | 必须 `<d>[Chinese] …</d>` |
| 台词被翻译成英文 | 口型/内容错 | `<d>` 内保留中文原文 |
| 把 BGM 写进 overall_soundscape | 声音层混乱 | 观众独享的配乐放 `non_diegetic_music` |
| 多参考里标签前后不一致 | 参考失效 | 六段用同一套标签，不改含义 |
| 用 "cinematic, beautiful" 这类空词堆砌 | 没有有效信息 | 写具体构图、光位、材质、动作 |
| 时长写 5 秒却描述了 12 秒的事 | 节奏被压缩变形 | 描述量与时长匹配（4–15 秒） |

## 六、和本项目工作流的对应

- `minimax-h3-首帧生视频` → I2VA
- `minimax-h3-首尾帧生视频` → FL2VA
- `minimax-h3-尾帧生视频` → L2VA
- `minimax-h3-文生视频` → T2VA
- `minimax-h3-多参考生视频` / `fasth3-omni-多参考生视频` → Ref2VA
- `fasth3-首帧生视频` / `wan2.2-5b` → 也用同一套结构（首帧用 I2VA 第一行，纯文生用三段式）

写进节点的提示词就是**整段结构文本**，不要只把 `integrated_multimodal_description` 的内容粘进去，也不要额外包 markdown 代码块。
