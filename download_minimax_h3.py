# -*- coding: utf-8 -*-
"""MiniMax H3 Image (ComfyUI) model downloader with live progress web UI.

Run with: C:/ComfyUI/python312/python.exe C:/new_wwdm_cyui/download_minimax_h3.py
Open: http://127.0.0.1:8899
"""
import os
import sys
import time
import json
import threading
from collections import deque

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ["NO_PROXY"] = "*"

import requests
from flask import Flask, Response, jsonify, render_template_string

ROOT = r"C:\ComfyUI\ComfyUI\models"
REPO = "Comfy-Org/MiniMax-H3-Image"
BASE = "https://hf-mirror.com/%s/resolve/main/" % REPO
PORT = 8899

MODELS = [
    dict(key="dit", name="minimax_h3_image_pruned_int8_convrot.safetensors",
         subdir="diffusion_models", size=20979314802,
         path="diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors",
         label="DiT · INT8 ConvRot (21 GB)"),
    dict(key="clip", name="qwen3vl_32b_minimax_h3_int8_convrot.safetensors",
         subdir="text_encoders", size=27141342152,
         path="text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors",
         label="Qwen3VL 32B 文本编码器 (27 GB)"),
    dict(key="vae", name="minimax_h3_image_vae_fp16.safetensors",
         subdir="vae", size=1168505312,
         path="vae/minimax_h3_image_vae_fp16.safetensors",
         label="H3 Image VAE · FP16 (1.2 GB)"),
    dict(key="pe", name="qwen3.5_9b_w4a8_gptq.safetensors",
         subdir="text_encoders", size=7343591088,
         path="text_encoders/qwen3.5_9b_w4a8_gptq.safetensors",
         label="Qwen3.5 9B 提示词增强器 (7.3 GB)"),
]

_pause = threading.Event()
_lock = threading.Lock()
_log = deque(maxlen=200)
_state = {"running": False, "started": False, "done": False}


def log(msg):
    with _lock:
        _log.append("%s  %s" % (time.strftime("%H:%M:%S"), msg))


def init_state():
    for m in MODELS:
        final = os.path.join(ROOT, m["subdir"], m["name"])
        m["final"] = final
        m["part"] = final + ".part"
        m["bytes"] = 0
        m["speed"] = 0.0
        m["eta"] = -1
        m["attempt"] = 0
        m["error"] = ""
        m["status"] = "pending"
        if os.path.isfile(final):
            actual = os.path.getsize(final)
            if actual == m["size"]:
                m["status"] = "skipped"
                m["bytes"] = m["size"]
                log("已存在，跳过：%s" % m["name"])
            else:
                m["status"] = "error"
                m["error"] = "本地文件大小为 %.2f GiB，与预期 %.2f GiB 不符（未覆盖）" % (
                    actual / 2 ** 30, m["size"] / 2 ** 30)
                log("大小不匹配：%s" % m["name"])
        elif os.path.isfile(m["part"]):
            m["bytes"] = min(os.path.getsize(m["part"]), m["size"])
            log("发现未完成文件，将从 %.2f GiB 处续传：%s" % (m["bytes"] / 2 ** 30, m["name"]))


def session():
    s = requests.Session()
    s.trust_env = False  # 绕过系统代理
    s.headers.update({"User-Agent": "wwdm-model-downloader/1.0"})
    return s


def download_one(m):
    """Return True if completed, False if paused, raise on error."""
    os.makedirs(os.path.dirname(m["final"]), exist_ok=True)
    url = BASE + m["path"] + "?download=true"
    start = m["bytes"]

    if start and os.path.isfile(m["part"]):
        start = min(os.path.getsize(m["part"]), m["size"])
    else:
        start = 0
        m["bytes"] = 0

    if start >= m["size"]:
        os.replace(m["part"], m["final"])
        m["status"] = "done"
        m["bytes"] = m["size"]
        log("续传数据完整，直接完成：%s" % m["name"])
        return True

    headers = {"Range": "bytes=%d-" % start} if start else {}
    s = session()
    r = s.get(url, headers=headers, stream=True, timeout=(30, 120))
    if start and r.status_code == 206:
        cr = r.headers.get("Content-Range", "")
        if not cr.startswith("bytes %d-" % start):
            r.close()
            raise RuntimeError("服务器续传起点不匹配：%s" % cr)
        mode = "ab"
    elif r.status_code == 200:
        mode = "wb"
        start = 0
        m["bytes"] = 0
    else:
        r.close()
        raise RuntimeError("HTTP %d" % r.status_code)

    r.raise_for_status()
    log("开始下载 %s（%s，起点 %.2f GiB）" % (
        m["name"], "续传" if mode == "ab" else "全新", start / 2 ** 30))
    t0 = window_t = time.time()
    window_b = m["bytes"]

    try:
        with open(m["part"], mode) as f:
            for chunk in r.iter_content(chunk_size=1024 * 1024):
                if _pause.is_set():
                    m["status"] = "paused"
                    log("已暂停：%s" % m["name"])
                    return False
                if not chunk:
                    continue
                f.write(chunk)
                m["bytes"] += len(chunk)
                now = time.time()
                if now - window_t >= 2:
                    m["speed"] = (m["bytes"] - window_b) / (now - window_t)
                    window_t, window_b = now, m["bytes"]
                if m["speed"] > 0:
                    m["eta"] = max(0, (m["size"] - m["bytes"]) / m["speed"])
                m["status"] = "downloading"
    finally:
        r.close()
        s.close()

    actual = os.path.getsize(m["part"])
    if actual != m["size"]:
        raise RuntimeError("下载结束但大小不符：%d / %d 字节" % (actual, m["size"]))
    os.replace(m["part"], m["final"])
    m["bytes"] = m["size"]
    m["status"] = "done"
    elapsed = time.time() - t0
    log("完成：%s（用时 %.1f 秒）" % (m["name"], elapsed))
    return True


def worker():
    _state["running"], _state["done"] = True, False
    try:
        for m in MODELS:
            if m["status"] in ("skipped", "done"):
                continue
            while m["status"] == "error":
                return  # 等待手动重试
            ok = False
            for attempt in range(1, 4):
                if _pause.is_set():
                    m["status"] = "paused"
                    break
                m["attempt"] = attempt
                m["error"] = ""
                try:
                    ok = download_one(m)
                    break
                except Exception as e:
                    m["error"] = "%s：%s" % (type(e).__name__, e)
                    log("第 %d 次失败 [%s]：%s" % (attempt, m["name"], e))
                    if attempt < 3:
                        time.sleep(3)
            if not ok and m["status"] != "paused":
                m["status"] = "error"
                log("停止：%s 下载失败，可在网页点「重试」" % m["name"])
                break
    finally:
        _state["running"] = False
        _state["done"] = all(x["status"] in ("done", "skipped") for x in MODELS)
        if _state["done"]:
            log("全部完成。")


def start_thread():
    if not _state["running"]:
        _state["started"] = True
        threading.Thread(target=worker, daemon=True).start()


HTML = r"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>MiniMax H3 Image 模型下载</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f7f9;color:#1f2329;font:14px/1.5 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
.wrap{max-width:900px;margin:32px auto;padding:0 20px}h1{font-size:22px;margin:0 0 4px}
.sub{color:#6b7280;margin-bottom:22px}.card{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin-bottom:14px;box-shadow:0 1px 2px rgba(0,0,0,.03)}
.row{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:10px}.name{font-weight:600}.meta{color:#6b7280;font-size:12px}
.bar{height:10px;background:#eef0f3;border-radius:99px;overflow:hidden}.fill{height:100%;width:0;background:#2563eb;border-radius:99px;transition:width .4s}
.fill.skipped{background:#9ca3af}.fill.done{background:#16a34a}.fill.error{background:#dc2626}.fill.paused{background:#f59e0b}
.stats{display:flex;gap:18px;flex-wrap:wrap;margin-top:8px;font-size:12px;color:#4b5563}
.badge{font-size:11px;padding:2px 8px;border-radius:99px;background:#eff6ff;color:#2563eb}
.badge.done{background:#dcfce7;color:#15803d}.badge.error{background:#fee2e2;color:#b91c1c}.badge.skipped{background:#f3f4f6;color:#4b5563}.badge.paused{background:#fef3c7;color:#b45309}
button{border:0;border-radius:8px;padding:8px 16px;background:#2563eb;color:#fff;font-weight:600;cursor:pointer}button:hover{opacity:.88}button.gray{background:#e5e7eb;color:#374151}
pre{background:#111827;color:#d1d5db;border-radius:10px;padding:14px;max-height:230px;overflow:auto;font-size:12px}
.actions{display:flex;gap:10px;margin-bottom:18px}.big{font-size:17px;font-weight:700}.muted{color:#6b7280;font-weight:400;font-size:12px;margin-left:8px}
</style></head><body><div class="wrap">
<h1>MiniMax H3 Image · 模型下载</h1>
<div class="sub">来源 Comfy-Org/MiniMax-H3-Image（HF 镜像） → C:\ComfyUI\ComfyUI\models · 仅下载缺失项 · 支持断点续传</div>
<div class="card"><div class="row"><div class="big">总进度 <span id="pct">0%</span><span class="muted" id="total"></span></div><span id="state" class="badge">准备中</span></div>
<div class="bar"><div id="totalFill" class="fill"></div></div></div>
<div class="actions"><button onclick="act('start')">开始 / 继续</button><button class="gray" onclick="act('pause')">暂停 / 恢复</button><button class="gray" onclick="act('retry')">重试失败项</button></div>
<div id="cards"></div>
<div class="card"><div class="name" style="margin-bottom:10px">运行日志</div><pre id="log"></pre></div>
</div><script>
const fmt=b=>b>=2**30?(b/2**30).toFixed(2)+' GiB':b>=2**20?(b/2**20).toFixed(0)+' MiB':b+' B';
const txt={pending:'等待',downloading:'下载中',paused:'已暂停',done:'已完成',skipped:'已存在',error:'失败'};
function render(d){
 const all=d.models, done=all.reduce((s,m)=>s+m.bytes,0), tot=all.reduce((s,m)=>s+m.size,0), pct=tot?done/tot*100:0;
 document.getElementById('pct').textContent=pct.toFixed(1)+'%';
 document.getElementById('total').textContent=fmt(done)+' / '+fmt(tot);
 document.getElementById('totalFill').style.width=pct+'%';
 const st=document.getElementById('state');st.textContent=d.paused?'已暂停':d.done?'全部完成':d.running?'下载中':'空闲';
 st.className='badge '+(d.done?'done':d.paused?'paused':'');
 document.getElementById('cards').innerHTML=all.map(m=>{
  const p=m.size?m.bytes/m.size*100:0;
  const sp=m.speed?(m.speed/2**20).toFixed(1)+' MB/s':'-';
  const eta=m.eta>=0&&m.status==='downloading'?Math.ceil(m.eta)+'s':'-';
  return `<div class="card"><div class="row"><div><span class="name">${m.label}</span><div class="meta">${m.name} · models/${m.subdir}/</div></div><span class="badge ${m.status}">${txt[m.status]||m.status}</span></div>
  <div class="bar"><div class="fill ${m.status}" style="width:${p}%"></div></div>
  <div class="stats"><span>${p.toFixed(1)}%</span><span>${fmt(m.bytes)} / ${fmt(m.size)}</span><span>速度 ${sp}</span><span>剩余 ${eta}</span>${m.error?`<span style="color:#dc2626">${m.error}</span>`:''}</div></div>`;
 }).join('');
 document.getElementById('log').textContent=d.log.join('\n');
}
async function refresh(){try{const r=await fetch('/api/status');render(await r.json())}catch(e){} }
async function act(a){await fetch('/api/'+a,{method:'POST'});refresh()}
refresh();setInterval(refresh,700);
setTimeout(()=>fetch('/api/start',{method:'POST'}).then(refresh),800);
</script></body></html>"""

app = Flask(__name__)


@app.route("/")
def index():
    return render_template_string(HTML)


@app.route("/api/status")
def status():
    with _lock:
        logs = list(_log)
    return jsonify(dict(models=MODELS, log=logs,
                        running=_state["running"], paused=_pause.is_set(),
                        done=_state["done"]))


@app.route("/api/start", methods=["POST"])
def api_start():
    start_thread()
    return "ok"


@app.route("/api/pause", methods=["POST"])
def api_pause():
    if _pause.is_set():
        _pause.clear()
        log("恢复下载")
    else:
        _pause.set()
        log("暂停下载")
    return "ok"


@app.route("/api/retry", methods=["POST"])
def api_retry():
    for m in MODELS:
        if m["status"] == "error":
            m["status"] = "pending"
            m["error"] = ""
            m["bytes"] = min(os.path.getsize(m["part"]), m["size"]) if os.path.isfile(m["part"]) else 0
    _pause.clear()
    start_thread()
    return "ok"


if __name__ == "__main__":
    init_state()
    log("共 %d 个模型，需下载 %.1f GiB，跳过 %d 个" % (
        len(MODELS),
        sum(m["size"] - m["bytes"] for m in MODELS) / 2 ** 30,
        sum(1 for m in MODELS if m["status"] == "skipped")))
    print("Open http://127.0.0.1:%d" % PORT, flush=True)
    app.run(host="127.0.0.1", port=PORT, threaded=True, debug=False)
