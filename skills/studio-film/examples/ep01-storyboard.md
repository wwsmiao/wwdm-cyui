# 示例：第 1 集《被大运送来的少年》完整拆解

用 `剧本测试.txt` 实跑出来的样板，可直接照抄结构。

## 一、资产清单（9 个）

| 资产 id | 类型 | 内容 | 参考素材 |
|---|---|---|---|
| char-linfan-modern | 人物 | 林凡，18 岁，蓝白校服、深色校裤、白球鞋，黑短发略乱 | 无 |
| char-linfan-ancient | 人物 | 林凡，穿越后：灰扑扑粗布短衫、束脚裤、布鞋，额头缠白布条 | 用 modern 版图片编辑改服装 |
| char-liyunyun | 人物 | 李芸芸，18 岁，浅青粗布衣裙，乌发挽在脑后，皮肤白皙 | 无 |
| char-grandma | 人物 | 银发老婆婆，70 岁，藏蓝布衣，拄木拐杖 | 无 |
| loc-crossroad | 场景 | 现代城市十字路口，秋日黄昏，斑马线、红绿灯、梧桐、玻璃幕墙 | 无 |
| loc-mountainpath | 场景 | 青石村外山道，黄昏，荒草、土路、远山、土坯房 | 无 |
| loc-village | 场景 | 青石村俯瞰全景，炊烟、田埂、黄牛 | 无 |
| prop-schoolbag | 道具 | 深蓝双肩书包，装着数学试卷 | 无 |
| prop-waterbag | 道具 | 皮制水囊，棕褐粗皮革、木塞、麻绳 | 无 |
| prop-exam-paper | 道具 | 手写数学模拟试卷，有红笔批改 | 无 |

**注意**：同一角色换装/受伤/年龄变化 → **每个造型单独一张四视图（16:9 一行四格）**（林凡现代版和古代版是两套资产）。

## 二、分镜表（8 镜 · 43 秒 · 竖屏 9:16）

| 镜 | 时长 | 景别/运镜 | 画面 | 出场 | 声音 | 模式 | 前置图 |
|---|---|---|---|---|---|---|---|
| 01 | 5s | 全景 缓慢推 | 黄昏十字路口，少年站在斑马线前等灯，车流虚化 | 林凡 | 城市底噪、红灯提示音 | 首帧生视频 | shot-01-first |
| 02 | 4s | 中景 手持 | 银发老婆婆拄拐走进马路中央，远处货车大灯逼近 | 婆婆 | 喇叭长鸣 | 首帧生视频 | shot-02-first |
| 03 | 5s | 跟拍 侧面 | 少年丢下书包冲进斑马线，脚步溅起尘土 | 林凡 | 急刹、惊呼 | 首帧生视频 | shot-03-first |
| 04 | 3s | 特写 固定 | 他双手推开老婆婆，两人身体交错的瞬间 | 林凡+婆婆 | 撞击前的静音 | 多参考 | char×2 |
| 05 | 4s | 高速摄影 | 白光吞没画面，试卷在半空翻卷 | — | 闷响、耳鸣 | 文生视频 | 无 |
| 06 | 6s | 近景 微推 | 山道草丛，少年睁眼，额头白布条渗血 | 林凡（古代） | 风声、鸟叫、呼吸 | 首帧生视频 | shot-06-first |
| 07 | 5s | 中景 固定 | 少女半跪在旁，用湿布巾擦他额头 | 林凡+李芸芸 | “你醒醒” | 多参考 | char×2 |
| 08 | 6s | 远景 缓拉 | 夕阳下少女扶他站起，两人走向村庄 | 林凡+李芸芸 | 脚步声、犬吠 | 首帧生视频 | shot-08-first |

## 三、首帧提示词样例（镜 06，已实测出图）

参考图：`char-linfan-ancient` 的定妆单图。

```
把参考图中的少年作为主角，改为电影分镜首帧：他躺在秋日山道旁的荒草丛里，刚从昏迷中睁眼，
额头缠着渗血的白布条，嘴唇发白，视线望向画面右上方；一只手撑着地面想坐起来。
镜头：竖屏近景，低机位，人物占画面下半部，上方留天空与远山；浅景深。
光线：黄昏侧逆光，暖橙色勾边，草叶透光。
风格：写实电影感，35mm，轻微颗粒。
负面：四视图，分格排版，多人并排，文字，水印，换脸，现代建筑，汽车，肢体畸形。
```

参数：`qwen-image-2.1-图片编辑`，`custom_size:true`，`864×1536`。实测 63 秒出图，人物与四视图一致。

## 四、视频提示词样例（H3 结构，不是自然语言）

### 镜 06 · 首帧生视频（I2VA）· 5 秒 · 无台词

```
For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.

integrated_multimodal_description: [Shot 1] Live-action, cinematic, a low-angle close shot frames the young man shown in <Picture 1> lying in dry grass beside a mountain path at dusk, preserving his face, short black hair, blood-stained white cloth wrapped around his forehead, and the blue-and-white school jacket. His chest rises slowly; his eyelids flutter open and his gaze drifts toward the upper right of the frame. The camera holds a static shot as his right hand presses into the soil and his shoulder lifts a little. Warm orange rim light from the low sun traces the grass blades and the edge of his jaw.

overall_soundscape: Dry wind moves through the grass while distant birds call once or twice. Fabric rustles against the soil as he shifts his weight, and his breathing is shallow and uneven.

non_diegetic_music: A single sustained low string note at a slow tempo, fading in under the wind and holding without swell.
```

### 镜 07 · 多参考（Ref2VA）· 5 秒 · 有台词

```
subject_definitions:
<Subject 1> is the young man in <Picture 1>, with short black hair, a blood-stained white cloth around his forehead, and a blue-and-white school jacket.
<Subject 2> is the young woman in <Picture 2>, with long black hair tied back, fair skin, and a pale celadon coarse-cloth dress.
<Subject 3> is the mountain path environment in <Picture 3>, with dry grass, a dirt track, distant blue-grey hills, and low earthen houses at dusk.

summary:
[reference generation] The target video shows <Subject 2> kneeling beside <Subject 1> on the ground of <Subject 3>, wiping his forehead and speaking to him as he wakes.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - his face, hair, forehead cloth, and school jacket are retained.
<Subject 2> (appears in [Shot 1]): fully_preserved - her face, tied-back hair, and celadon dress are retained.
<Subject 3> (appears in [Shot 1]): fully_preserved - the dry grass, dirt track, and dusk backlight are retained.

detailed_description:
The target video uses a realistic cinematic style with warm dusk backlight and shallow depth of field.
[Shot 1] A medium shot places <Subject 2> kneeling at the left of the frame beside <Subject 1>, who lies in the dry grass of <Subject 3>. She holds a damp cloth and wipes his forehead in one slow stroke. The camera pushes in with small amplitude at slow speed as his eyes open and find her face. <Subject 2> (S1), a young woman with a soft, slightly breathless voice, leans closer and says: <d>[Chinese] 你醒醒，能听见我说话吗？</d> Her lips close as she waits, and his gaze shifts toward her.

overall_soundscape: Wind moves through the dry grass and a faint dog bark carries from the village below. The damp cloth makes a soft wet sound against skin, and both of them breathe audibly.

non_diegetic_music: Sparse plucked strings at a slow tempo with a single sustained cello note underneath, fading before the line ends.
```

## 五、工作流与实测

- 镜 06 实测：`fasth3-首帧生视频`，`{"duration":5}`，约 6–7 分钟出片，608×1056；同样的任务交给 `minimax-h3-首帧生视频`，40 分钟只到 56%。
- 整集统一用 fasth3，最后统一放大，别逐镜跑 minimax。
- 台词镜（07）用 `fasth3-omni-多参考生视频`，参考图：林凡定妆 + 李芸芸定妆 + 山道场景主视角。

## 六、执行顺序（按轮次算）

| 批次 | 做什么 | 轮次 |
|---|---|---|
| 1 | 出 4 个角色四视图（16:9 一行四格，一批 2 张，分两次） | 6–8 |
| 2 | 出 3 组场景机位图（每组 1 主 + 3 派生，共 12 张）+ 2 个道具四视图 | 12 |
| 3 | 转 4 张定妆单图 | 8 |
| 4 | 出 6 张首帧 | 12 |
| 5 | 8 镜视频（一批 2 镜） | 16 |
| 6 | compose_video 合成 | 2 |

一次对话 12 轮，实际要 5–6 轮对话才能跑完一集。**每轮做完就停，报进度**。
