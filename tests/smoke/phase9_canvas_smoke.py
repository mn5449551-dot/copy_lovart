import json
import os
import base64
import time
import urllib.error
import urllib.request
from playwright.sync_api import expect, sync_playwright


BASE_URL = os.environ.get("LOVART_BASE_URL", "http://localhost:3000")
ENV_PATH = os.environ.get("LOVART_ENV_PATH", ".env")
PNG_BASE64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p94AAAAASUVORK5CYII="
)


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


def main():
    env = {**load_env(ENV_PATH), **os.environ}
    supabase_url = env.get("NEXT_PUBLIC_SUPABASE_URL")
    supabase_key = env.get("NEXT_PUBLIC_SUPABASE_ANON_KEY")
    service_key = env.get("SUPABASE_SERVICE_ROLE_KEY")

    if not supabase_url or not supabase_key:
        raise RuntimeError("supabase_public_env_missing")

    if not service_key:
        raise RuntimeError("supabase_service_role_env_missing_for_generated_fixture")

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": 1366, "height": 900})
        checks = []

        try:
            page.goto(BASE_URL, wait_until="networkidle")
            expect_text(page, "Lovart 让设计更简单")

            project = api(page, "/api/projects", {"method": "POST"})
            project_id = project["id"]
            owner_id = project["owner_id"]
            asset_path = f"{owner_id}/{project_id}/generated/phase9-smoke.png"
            upload_generated_fixture(supabase_url, service_key, asset_path)
            asset = supabase_rest(
                supabase_url,
                service_key,
                "generated_assets?select=*",
                {
                    "method": "POST",
                    "body": json.dumps(
                        {
                            "owner_id": owner_id,
                            "project_id": project_id,
                            "task_id": None,
                            "name": "Smoke asset",
                            "storage_path": asset_path,
                            "mime_type": "image/png",
                            "width": 180,
                            "height": 120,
                            "file_size": 67,
                        }
                    ),
                },
            )[0]
            element = api(
                page,
                f"/api/projects/{project_id}/elements",
                {
                    "method": "POST",
                    "body": json.dumps(
                        {
                            "assetId": asset["id"],
                            "x": 100,
                            "y": 80,
                            "width": 180,
                            "height": 120,
                            "zIndex": 0,
                        }
                    ),
                },
            )

            page.goto(f"{BASE_URL}/projects/{project_id}", wait_until="networkidle")
            wait_for_element_count(page, project_id, 1)
            expect(page.locator("canvas").first).to_be_visible(timeout=20_000)
            checks.append("canvas renders persisted element")

            page.get_by_title("放大").click()
            page.get_by_title("小地图").click()
            expect_text(page, "小地图")
            drag_canvas(page)
            checks.append("zoom pan minimap")

            page.get_by_title("图层").click()
            page.get_by_role("button", name="Smoke asset").click()
            expect(page.get_by_role("button", name="复制")).to_be_visible(timeout=20_000)
            checks.append("select exposes real element actions")

            page.get_by_text("复制", exact=True).click()
            wait_for_element_count(page, project_id, 2)
            checks.append("copy creates element")

            page.get_by_text("删除", exact=True).click()
            wait_for_element_count(page, project_id, 1)
            assets_after_delete = api(page, f"/api/projects/{project_id}/assets")
            assert any(item["id"] == asset["id"] for item in assets_after_delete), "asset preserved"
            checks.append("delete preserves generated asset")

            for remaining in api(page, f"/api/projects/{project_id}")["canvasElements"]:
                api(page, f"/api/elements/{remaining['id']}", {"method": "DELETE"})
            page.reload(wait_until="networkidle")
            page.get_by_title("已生成文件列表").click()
            expect_text(page, "Smoke asset")
            page.get_by_title("预览").first.click()
            expect(page.get_by_title("关闭").last).to_be_visible(timeout=20_000)
            page.get_by_title("关闭").last.click()
            page.get_by_title("放回画布").last.click()
            expect_text(page, "将从历史记录创建")
            page.get_by_role("button", name="放回画布").last.click()
            wait_for_element_count(page, project_id, 1)
            checks.append("preview and put-back")

            page.get_by_title("画布背景").click()
            page.get_by_label("背景色十六进制").fill("#ffffff")
            page.get_by_text("应用", exact=True).click()
            wait_for_project_background(page, project_id, "#FFFFFF")
            checks.append("background color")

            api(page, f"/api/projects/{project_id}", {"method": "DELETE"})
            print(json.dumps({"status": "ok", "checks": checks}, ensure_ascii=False))
        finally:
            browser.close()


def expect_text(page, text):
    page.get_by_text(text, exact=False).first.wait_for(timeout=20_000)


def api(page, path, options=None):
    return page.evaluate(
        """
        async ({ path, options }) => {
          const response = await fetch(path, {
            credentials: "include",
            ...(options || {}),
            headers: {
              "content-type": "application/json",
              ...((options || {}).headers || {})
            }
          });
          const body = await response.json();
          if (!response.ok) throw new Error(JSON.stringify(body));
          return body;
        }
        """,
        {"path": path, "options": options or {}},
    )


def session(page, supabase_url):
    return page.evaluate(
        """
        (supabaseUrl) => {
          const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
          const raw = document.cookie
            .split(";")
            .map((item) => item.trim())
            .find((item) => item.startsWith(`sb-${projectRef}-auth-token=`));
          if (!raw) throw new Error("missing auth cookie");
          const value = decodeURIComponent(raw.split("=").slice(1).join("="));
          const json = value.startsWith("base64-") ? atob(value.slice(7)) : value;
          return JSON.parse(json);
        }
        """,
        supabase_url,
    )


def supabase_rest(supabase_url, service_key, path, options=None):
    options = options or {}
    body = options.get("body")
    data = body.encode("utf-8") if isinstance(body, str) else None
    request = urllib.request.Request(
        f"{supabase_url}/rest/v1/{path}",
        data=data,
        method=options.get("method", "GET"),
        headers={
            "apikey": service_key,
            "authorization": f"Bearer {service_key}",
            "content-type": "application/json",
            "prefer": "return=representation",
            **options.get("headers", {}),
        },
    )

    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                text = response.read().decode("utf-8")
                return json.loads(text) if text else None
        except urllib.error.HTTPError as error:
            details = error.read().decode("utf-8")
            raise RuntimeError(f"supabase_rest_failed:{error.code}:{details}") from error
        except urllib.error.URLError as error:
            if attempt == 2:
                raise RuntimeError(f"supabase_rest_network_failed:{error.reason}") from error
            time.sleep(0.5 * (attempt + 1))


def upload_generated_fixture(supabase_url, service_key, path):
    request = urllib.request.Request(
        f"{supabase_url}/storage/v1/object/generated/{path}",
        data=base64.b64decode(PNG_BASE64),
        method="POST",
        headers={
            "apikey": service_key,
            "authorization": f"Bearer {service_key}",
            "content-type": "image/png",
            "x-upsert": "true",
        },
    )

    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=30):
                return
        except urllib.error.HTTPError as error:
            details = error.read().decode("utf-8")
            raise RuntimeError(f"generated_fixture_upload_failed:{error.code}:{details}") from error
        except urllib.error.URLError as error:
            if attempt == 2:
                raise RuntimeError(f"generated_fixture_upload_network_failed:{error.reason}") from error
            time.sleep(0.5 * (attempt + 1))


def wait_for_element_value(page, project_id, element_id, key, expected):
    page.wait_for_function(
        """
        async ({ projectId, elementId, key, expected }) => {
          const response = await fetch(`/api/projects/${projectId}`, { credentials: "include" });
          const body = await response.json();
          const element = body.canvasElements.find((item) => item.id === elementId);
          return element && Math.round(Number(element[key])) === expected;
        }
        """,
        arg={"projectId": project_id, "elementId": element_id, "key": key, "expected": expected},
        timeout=20_000,
    )


def wait_for_element_count(page, project_id, expected):
    page.wait_for_function(
        """
        async ({ projectId, expected }) => {
          const response = await fetch(`/api/projects/${projectId}`, { credentials: "include" });
          const body = await response.json();
          return body.canvasElements.length === expected;
        }
        """,
        arg={"projectId": project_id, "expected": expected},
        timeout=20_000,
    )


def wait_for_project_background(page, project_id, expected):
    page.wait_for_function(
        """
        async ({ projectId, expected }) => {
          const response = await fetch(`/api/projects/${projectId}`, { credentials: "include" });
          const body = await response.json();
          return body.project.canvas_background.toUpperCase() === expected;
        }
        """,
        arg={"projectId": project_id, "expected": expected},
        timeout=20_000,
    )


def drag_canvas(page):
    box = page.locator("canvas").first.bounding_box()
    if not box:
        raise RuntimeError("missing canvas")
    page.mouse.move(box["x"] + 500, box["y"] + 300)
    page.mouse.down()
    page.mouse.move(box["x"] + 560, box["y"] + 330)
    page.mouse.up()


if __name__ == "__main__":
    main()
