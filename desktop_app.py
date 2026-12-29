#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AItoNovel 原生桌面客户端入口（基于 pywebview + Windows WebView2）
双击打包后的 AItoNovel.exe 即可弹出独立桌面窗口，无需安装 Python，关闭窗口自动退出后台服务。
"""

import sys
import traceback
from pathlib import Path

import webview

import server as local_server


def get_app_data_dir() -> Path:
    if getattr(sys, "frozen", False):
        root = Path(sys.executable).resolve().parent
        data_dir = root / "app_data"
    else:
        root = Path(__file__).resolve().parent
        data_dir = root / ".app_data"
    data_dir.mkdir(parents=True, exist_ok=True)
    return data_dir


def main():
    httpd = None
    try:
        httpd, port = local_server.start_server_in_background(local_server.DEFAULT_PORT)
        url = f"http://127.0.0.1:{port}"
        storage_dir = get_app_data_dir()

        # 允许导出 .md 报告下载
        webview.settings["ALLOW_DOWNLOADS"] = True

        webview.create_window(
            title="AItoNovel — AI 味体检 · 读者审稿 · AI 责编",
            url=url,
            width=1380,
            height=880,
            min_size=(1024, 680),
            resizable=True,
            text_select=True,
        )

        # 关闭私密模式并指定持久化目录，确保浏览器 localStorage 中的 API Key 与自定义词库长期保存
        webview.start(
            gui="edgechromium",
            private_mode=False,
            storage_path=str(storage_dir),
            debug=False,
        )
    except Exception:
        # 无控制台模式下若发生启动异常，写入同级目录日志便于排查
        err_log = (
            Path(sys.executable).resolve().parent / "AItoNovel_error.log"
            if getattr(sys, "frozen", False)
            else Path(__file__).resolve().parent / "AItoNovel_error.log"
        )
        try:
            err_log.write_text(traceback.format_exc(), encoding="utf-8")
        except Exception:
            pass
        raise
    finally:
        if httpd is not None:
            try:
                httpd.shutdown()
                httpd.server_close()
            except Exception:
                pass


if __name__ == "__main__":
    main()
