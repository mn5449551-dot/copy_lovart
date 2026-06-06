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

    cleanup_project_ids = []

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": 1366, "height": 900})
        checks = []

        try:
            page.goto(BASE_URL, wait_until="networkidle")
            expect_text(page, "Lovart 让设计更简单")

            cover_project = api(page, "/api/projects", {"method": "POST"})
            cleanup_project_ids.append(cover_project["id"])
            owner_id = cover_project["owner_id"]
            cover_path = f"{owner_id}/generated/phase10-cover.png"
            upload_generated_fixture(supabase_url, service_key, cover_path)
            cover_asset = supabase_rest(
                supabase_url,
                service_key,
                "generated_assets?select=*",
                {
                    "method": "POST",
                    "body": json.dumps(
                        {
                            "owner_id": owner_id,
                            "project_id": cover_project["id"],
                            "task_id": None,
                            "name": "Phase 10 cover",
                            "storage_path": cover_path,
                            "mime_type": "image/png",
                            "width": 180,
                            "height": 120,
                            "file_size": 67,
                        }
                    ),
                },
            )[0]
            supabase_rest(
                supabase_url,
                service_key,
                f"projects?id=eq.{cover_project['id']}&select=*",
                {
                    "method": "PATCH",
                    "body": json.dumps({"cover_asset_id": cover_asset["id"]}),
                },
            )
            page.goto(f"{BASE_URL}/projects", wait_until="networkidle")
            expect(page.locator("img[alt='项目封面']").first).to_be_visible(timeout=20_000)
            checks.append("project cover thumbnail")

            page.get_by_title("新建项目").click()
            page.wait_for_url("**/projects/*", timeout=20_000)
            rail_project_id = page.url.rstrip("/").split("/")[-1]
            cleanup_project_ids.append(rail_project_id)
            checks.append("rail new project")

            canvas_project = api(page, "/api/projects", {"method": "POST"})
            cleanup_project_ids.append(canvas_project["id"])
            canvas_owner_id = canvas_project["owner_id"]
            asset_path = f"{canvas_owner_id}/generated/phase10-keyboard.png"
            upload_generated_fixture(supabase_url, service_key, asset_path)
            asset = supabase_rest(
                supabase_url,
                service_key,
                "generated_assets?select=*",
                {
                    "method": "POST",
                    "body": json.dumps(
                        {
                            "owner_id": canvas_owner_id,
                            "project_id": canvas_project["id"],
                            "task_id": None,
                            "name": "Keyboard asset",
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
                f"/api/projects/{canvas_project['id']}/elements",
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
            page.goto(f"{BASE_URL}/projects/{canvas_project['id']}", wait_until="networkidle")
            page.get_by_label("画布工作区").click()
            page.keyboard.press("c")
            expect(page.get_by_label("对话输入")).to_be_focused(timeout=20_000)
            checks.append("canvas c focuses prompt")

            assert_no_horizontal_overflow(page)
            page.get_by_title("收起对话").click()
            page.wait_for_timeout(300)
            assert_no_horizontal_overflow(page)
            page.get_by_title("展开对话").click()
            page.wait_for_timeout(300)
            assert_no_horizontal_overflow(page)
            checks.append("panel collapse reopen keeps layout width")

            page.get_by_title("图层").click()
            page.get_by_role("button", name="Keyboard asset").click()
            expect(page.get_by_role("button", name="复制")).to_be_visible(timeout=20_000)
            page.locator("canvas").first.click(position={"x": 860, "y": 520})
            expect(page.get_by_role("button", name="复制")).to_be_hidden(timeout=5_000)
            checks.append("canvas empty click clears selection")
            page.get_by_role("button", name="Keyboard asset").click()
            page.get_by_label("画布工作区").focus()
            page.keyboard.press("Meta+C")
            page.keyboard.press("Meta+V")
            wait_for_element_count(page, canvas_project["id"], 2)
            page.keyboard.press("Delete")
            wait_for_element_absent(page, canvas_project["id"], element["id"])
            checks.append("canvas keyboard copy paste delete")

            print(json.dumps({"status": "ok", "checks": checks}, ensure_ascii=False), flush=True)
        finally:
            for project_id in cleanup_project_ids:
                try:
                    api(page, f"/api/projects/{project_id}", {"method": "DELETE"})
                except Exception:
                    pass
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


def wait_for_element_absent(page, project_id, element_id):
    page.wait_for_function(
        """
        async ({ projectId, elementId }) => {
          const response = await fetch(`/api/projects/${projectId}`, { credentials: "include" });
          const body = await response.json();
          return !body.canvasElements.some((item) => item.id === elementId);
        }
        """,
        arg={"projectId": project_id, "elementId": element_id},
        timeout=20_000,
    )


def assert_no_horizontal_overflow(page):
    metrics = page.evaluate(
        """
        () => ({
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth
        })
        """
    )
    assert metrics["scrollWidth"] <= metrics["innerWidth"], (
        f"horizontal overflow detected: scrollWidth={metrics['scrollWidth']} "
        f"innerWidth={metrics['innerWidth']}"
    )


if __name__ == "__main__":
    main()
