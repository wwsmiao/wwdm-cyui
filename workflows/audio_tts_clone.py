"""Breeze TTS 2 声音克隆：给一段参考音频 + 它的逐字稿，用这个音色朗读新文本。

节点分工（改映射前先看这里）：
  9 BreezeTTS2LoadModel：模型 / 精度 / 设备 / 注意力 / 解码模式
  10 LoadAudio：参考音频（提交时由任务注入，支持 input 子目录）
  8 BreezeTTS2VoiceClone：text（要朗读的新内容）/ reference_text（参考音频的逐字稿）
                          + cfg_scale / max_new_tokens / 温度 / top_k / top_p / 重复惩罚 / seed
  11 SaveAudioAdvanced：filename_prefix / format（flac 无损）

和其它工作流的区别：
  · kind = audio，needs_audio = True：必须给一段参考音频，否则后端直接报错
  · 参考音频走 params["audio"]（ComfyUI input 里的文件名），映射到 LoadAudio.audio
  · 参考音频的逐字稿 reference_text 必填，写错会明显影响音色还原
"""
from workflows.base import Workflow


class BreezeTTSClone(Workflow):
    id = "breeze-tts-声音克隆"
    name = "Breeze TTS 声音克隆"
    description = "参考音频克隆音色 · 需要参考音频 + 逐字稿"
    kind = "audio"
    needs_audio = True
    supports_size = False
    supports_batch = False
    graph_file = "breeze-tts-声音克隆.json"

    mapping = {
        "prompt": ["8", "inputs", "text"],
        "seed": ["8", "inputs", "seed"],
        "audio": ["10", "inputs", "audio"],
    }

    param_map = {
        "reference_text": ["8", "inputs", "reference_text"],
        "seed": ["8", "inputs", "seed"],
        "cfg_scale": ["8", "inputs", "cfg_scale"],
        "max_new_tokens": ["8", "inputs", "max_new_tokens"],
        "temperature": ["8", "inputs", "temperature"],
        "top_k": ["8", "inputs", "top_k"],
        "top_p": ["8", "inputs", "top_p"],
        "repetition_penalty": ["8", "inputs", "repetition_penalty"],
        "depth_temperature": ["8", "inputs", "depth_temperature"],
        "depth_top_k": ["8", "inputs", "depth_top_k"],
        "depth_top_p": ["8", "inputs", "depth_top_p"],
    }

    settings_fields = [
        {"key": "reference_text", "label": "参考音频逐字稿", "type": "textarea",
         "hint": "必须和参考音频里说的话完全一致"},
        {"key": "seed", "label": "种子（-1 随机）", "type": "number"},
        {"key": "cfg_scale", "label": "CFG", "type": "number", "hint": "克隆一般 1 左右"},
        {"key": "max_new_tokens", "label": "最长 token", "type": "number", "hint": "1500 约 1 分钟"},
        {"key": "temperature", "label": "温度", "type": "number"},
        {"key": "top_k", "label": "top_k", "type": "number"},
        {"key": "top_p", "label": "top_p", "type": "number"},
        {"key": "repetition_penalty", "label": "重复惩罚", "type": "number"},
        {"key": "depth_temperature", "label": "深层温度", "type": "number"},
        {"key": "depth_top_k", "label": "深层 top_k", "type": "number"},
        {"key": "depth_top_p", "label": "深层 top_p", "type": "number"},
    ]


WORKFLOW = BreezeTTSClone()
