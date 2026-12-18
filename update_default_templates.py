"""一次性升级脚本：把「设置 → 提示词模版」里的内置模版刷新为 config.py 里的最新默认值。

用法：python update_default_templates.py
- 只替换 id 相同的内置模版（tpl_polish / tpl_reverse / tpl_edit / tpl_minimax）的 system / user；
- 用户自己新建的模版、改名、删除、功能绑定全部保留；
- 原设置备份到 data/settings.json.bak.templates；需要 --force 才会把内置模版被改过的内容也覆盖。
"""
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from config import DEFAULT_PROMPT_TEMPLATES  # noqa: E402

SETTINGS = ROOT / "data" / "settings.json"


def main():
    force = "--force" in sys.argv
    if not SETTINGS.exists():
        print("找不到 data/settings.json，先在软件里保存一次设置")
        return 1
    data = json.loads(SETTINGS.read_text(encoding="utf-8"))
    current = data.get("prompt_templates")
    if not isinstance(current, list) or not current:
        print("设置里还没有 prompt_templates，无需升级")
        return 0
    by_id = {t.get("id"): t for t in current if isinstance(t, dict)}
    changed = 0
    for tpl in DEFAULT_PROMPT_TEMPLATES:
        cur = by_id.get(tpl["id"])
        if not cur:
            current.append(dict(tpl))
            changed += 1
            print("新增内置模版:", tpl["name"])
            continue
        if not tpl.get("builtin"):
            continue
        same = cur.get("system") == tpl["system"] and cur.get("user") == tpl["user"]
        if same:
            continue
        if not force and not cur.get("builtin"):
            print("跳过用户模版:", tpl["name"])
            continue
        cur["name"] = tpl["name"]
        cur["system"] = tpl["system"]
        cur["user"] = tpl["user"]
        cur["builtin"] = True
        changed += 1
        print("刷新内置模版:", tpl["name"])
    if not changed:
        print("内置模版已是最新，无需升级")
        return 0
    shutil.copy2(SETTINGS, str(SETTINGS) + ".bak.templates")
    data["prompt_templates"] = current
    SETTINGS.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"已更新 {changed} 个模版（原设置备份在 data/settings.json.bak.templates）；重启软件后生效")
    return 0


if __name__ == "__main__":
    sys.exit(main())
