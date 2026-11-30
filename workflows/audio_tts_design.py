"""Breeze TTS 2 声音设计：用一段音色描述把文字读出来，不需要参考音频。

节点分工（改映射前先看这里）：
  3 BreezeTTS2LoadModel：模型 / 精度 / 设备 / 注意力 / 解码模式
  2 BreezeTTS2VoiceDesign：text（要朗读的内容）/ instruction（音色描述）
                          + cfg_scale / max_new_tokens / 温度 / top_k / top_p / 重复惩罚 / seed
  4 SaveAudioAdvanced：filename_prefix / format（flac 无损）

和其它工作流的区别：
  · kind = audio：出的是音频文件，没有尺寸、张数概念（supports_size / supports_batch 关掉）
  · 创作区输入的提示词就是要朗读的文字；音色由「风格指令」控制，可在设置里改默认值
"""
from workflows.base import Workflow


class BreezeTTSDesign(Workflow):
    id = "breeze-tts-声音设计"
    name = "Breeze TTS 声音设计"
    description = "文字转语音 · 用音色描述控制嗓音 · 无需参考音频"
    kind = "audio"
    supports_size = False
    supports_batch = False
    graph_file = "breeze-tts-声音设计.json"

    mapping = {
        "prompt": ["2", "inputs", "text"],
        "seed": ["2", "inputs", "seed"],
    }

    param_map = {
        "instruction": ["2", "inputs", "instruction"],
        "seed": ["2", "inputs", "seed"],
        "cfg_scale": ["2", "inputs", "cfg_scale"],
        "max_new_tokens": ["2", "inputs", "max_new_tokens"],
        "temperature": ["2", "inputs", "temperature"],
        "top_k": ["2", "inputs", "top_k"],
        "top_p": ["2", "inputs", "top_p"],
        "repetition_penalty": ["2", "inputs", "repetition_penalty"],
        "depth_temperature": ["2", "inputs", "depth_temperature"],
        "depth_top_k": ["2", "inputs", "depth_top_k"],
        "depth_top_p": ["2", "inputs", "depth_top_p"],
    }

    # 设置面板：音色描述放在最前面，其余是采样参数
    settings_fields = [
        {"key": "instruction", "label": "音色描述", "type": "textarea",
         "hint": "英文效果最好，例如 A warm young woman, calm delivery"},
        {"key": "seed", "label": "种子（-1 随机）", "type": "number"},
        {"key": "cfg_scale", "label": "CFG", "type": "number", "hint": "4 左右"},
        {"key": "max_new_tokens", "label": "最长 token", "type": "number", "hint": "1500 约 1 分钟"},
        {"key": "temperature", "label": "温度", "type": "number"},
        {"key": "top_k", "label": "top_k", "type": "number"},
        {"key": "top_p", "label": "top_p", "type": "number"},
        {"key": "repetition_penalty", "label": "重复惩罚", "type": "number"},
        {"key": "depth_temperature", "label": "深层温度", "type": "number"},
        {"key": "depth_top_k", "label": "深层 top_k", "type": "number"},
        {"key": "depth_top_p", "label": "深层 top_p", "type": "number"},
    ]


WORKFLOW = BreezeTTSDesign()
