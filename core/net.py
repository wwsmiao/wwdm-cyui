"""外网请求（大模型接口）统一走这里。

为什么不让 urllib 自己读环境变量：创作台常常由脚本 / IDE 启动，环境里带的是
「启动那一刻」的代理端口。代理重启后端口就失效，urllib 会一直报
`[WinError 10061] 由于目标计算机积极拒绝`，看起来像接口挂了，其实只是代理没了。

默认直连（显式忽略 http_proxy / https_proxy 环境变量）；确实需要走代理的机器，
在 设置 → AI Agent 里填代理地址即可。
"""
import urllib.request


def opener(proxy: str = ""):
    proxy = str(proxy or "").strip()
    if proxy:
        handler = urllib.request.ProxyHandler({"http": proxy, "https": proxy})
    else:
        # 空字典 = 不用任何代理（也不读环境变量）
        handler = urllib.request.ProxyHandler({})
    return urllib.request.build_opener(handler)


def open_url(request, timeout: float = 60, proxy: str = ""):
    return opener(proxy).open(request, timeout=timeout)
