import json
import os
from playwright.sync_api import sync_playwright


BASE_URL = os.environ.get("LOVART_BASE_URL", "http://localhost:3000")
ENV_PATH = os.environ.get("LOVART_ENV_PATH", ".env")


def load_env(path):
    values = {}
    if not os.path.exists(path):
        return values
    with open(path, "r", encoding="utf-8") as env_file:
        for line in env_file:
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or "=" not in stripped:
                continue
            key, value = stripped.split("=", 1)
            values[key.strip()] = value.strip().strip("\"'")
    return values


def launch(playwright):
    try:
        return playwright.chromium.launch(channel="chrome", headless=True)
    except Exception:
        return playwright.chromium.launch(headless=True)


def main():
    env = {**load_env(ENV_PATH), **os.environ}
    if not env.get("NEXT_PUBLIC_SUPABASE_URL") or not env.get("NEXT_PUBLIC_SUPABASE_ANON_KEY"):
        raise RuntimeError("supabase_public_env_missing")

    checks = []

    def check(name, condition):
        checks.append({"name": name, "ok": bool(condition)})

    with sync_playwright() as playwright:
        browser = launch(playwright)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        # neutralize the Next.js dev overlay so it cannot intercept toolbar clicks
        page.add_init_script("""
            const s=document.createElement('style');
            s.textContent='nextjs-portal{display:none!important;pointer-events:none!important}';
            document.documentElement.appendChild(s);
        """)

        # HOME: matches the reference (no rail, no preview panel)
        page.goto(BASE_URL, wait_until="networkidle")
        page.wait_for_timeout(1500)
        check("home_no_rail", page.get_by_title("首页").count() == 0)
        check("home_no_preview_panel", page.locator("text=对话预览").count() == 0)
        check("home_brand", page.locator("text=Lovart 让设计更简单").count() == 1)
        check("home_model_popover", page.get_by_title("选择模型").count() == 1)
        check("home_thinking_toggle", page.get_by_title("思考模式").count() == 1)

        # PROJECTS: create a project, then delete requires confirm dialog
        page.locator("text=新建项目").first.click()
        page.wait_for_url("**/projects/**", timeout=30000)
        page.wait_for_timeout(1500)
        # wait for the lazy-loaded Konva workspace toolbar before canvas checks
        page.get_by_title("画布背景").wait_for(state="visible", timeout=15000)
        # CANVAS controls
        check("canvas_logo_home", page.get_by_title("返回首页").count() == 1)
        check("canvas_no_rail", page.locator("text=共享画布").count() == 0)
        check("canvas_history_btn", page.get_by_title("历史对话").count() == 1)
        check("canvas_collapse_btn", page.get_by_title("收起对话").count() == 1)
        check("canvas_thinking_toggle", page.get_by_title("思考模式").count() == 1)
        check("canvas_empty_hint", page.locator("text=输入你的想法开始创作，或按 C 开始对话").count() == 1)

        # history dropdown + search
        page.get_by_title("历史对话").click()
        page.wait_for_timeout(300)
        check("history_search_box", page.get_by_placeholder("请输入搜索关键词").count() == 1)
        page.keyboard.press("Escape")

        # collapse then expand
        page.get_by_title("收起对话").click()
        page.wait_for_timeout(300)
        check("collapse_then_expand", page.get_by_title("展开对话").count() == 1)
        page.get_by_title("展开对话").click()
        page.wait_for_timeout(300)

        # @ mention picker opens and consumes the "@"
        ta = page.get_by_label("对话输入")
        ta.click()
        ta.type("@")
        page.wait_for_timeout(400)
        check("mention_picker", page.get_by_placeholder("搜索画布元素").count() == 1)
        check("mention_at_consumed", ta.input_value() == "")
        page.keyboard.press("Escape")

        # background panel: presets + invalid hex disables apply
        page.get_by_title("画布背景").click()
        page.wait_for_timeout(300)
        check("bg_title", page.locator("text=画布背景色").count() == 1)
        check("bg_preset", page.get_by_title("#F5F5F5").count() == 1)
        page.get_by_label("背景色十六进制").fill("zzz")
        page.wait_for_timeout(200)
        check("bg_invalid_hex_error", page.locator("text=请输入有效的十六进制颜色").count() == 1)
        check("bg_apply_disabled", page.get_by_role("button", name="应用").is_disabled())
        page.get_by_title("画布背景").click()

        # zoom level menu
        page.locator("button:has-text('%')").first.click()
        page.wait_for_timeout(300)
        check("zoom_menu", page.locator("text=适应内容").count() == 1)

        # PROJECTS grid delete confirmation
        page.goto(f"{BASE_URL}/projects", wait_until="networkidle")
        page.wait_for_timeout(1500)
        check("projects_card_menu", page.get_by_title("项目操作").count() >= 1)
        page.get_by_title("项目操作").first.click()
        page.wait_for_timeout(300)
        page.get_by_role("button", name="删除").click()
        page.wait_for_timeout(400)
        check("delete_confirm_dialog", page.locator("text=确定删除项目").count() == 1)

        browser.close()

    failed = [c for c in checks if not c["ok"]]
    print(json.dumps({"checks": checks, "failed": [c["name"] for c in failed]}, ensure_ascii=False, indent=2))
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
