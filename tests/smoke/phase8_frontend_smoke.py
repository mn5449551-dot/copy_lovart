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


def main():
    env = {**load_env(ENV_PATH), **os.environ}
    supabase_url = env.get("NEXT_PUBLIC_SUPABASE_URL")
    supabase_key = env.get("NEXT_PUBLIC_SUPABASE_ANON_KEY")

    if not supabase_url or not supabase_key:
        raise RuntimeError("supabase_public_env_missing")

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": 1366, "height": 900})
        checks = []

        try:
            page.goto(BASE_URL, wait_until="networkidle")
            expect_text(page, "Lovart 让设计更简单")
            wait_for_api_ready(page, supabase_url)
            recent_project_id = create_blank_project(page)
            page.reload(wait_until="networkidle")
            expect_text(page, "Lovart 让设计更简单")
            wait_for_api_ready(page, supabase_url)
            expect_text(page, "最近项目")
            expect_text(page, "查看全部")
            checks.append("home shell loaded")

            page.get_by_text("查看全部").click()
            page.wait_for_url("**/projects")
            expect_text(page, "项目")
            expect_text(page, "选择项目")
            expect_text(page, "新建项目")
            checks.append("projects shell loaded")

            project_id = create_blank_project(page)

            page.goto(f"{BASE_URL}/projects/{project_id}", wait_until="networkidle")
            expect_text(page, "Untitled")
            expect_text(page, "新对话")
            expect_text(page, "输入你的想法")
            checks.append("canvas shell loaded")

            task_id = create_pending_task_fixture(page, supabase_url, supabase_key, project_id)
            page.goto(
                f"{BASE_URL}/projects/{project_id}?taskId={task_id}",
                wait_until="domcontentloaded",
            )
            expect_text(page, "生成中")
            page.get_by_role("complementary").get_by_role("button", name="取消").click()
            expect_text(page, "已取消")
            checks.append("task state displayed and cancelable")

            delete_project(page, project_id)
            delete_project(page, recent_project_id)

            print(json.dumps({"status": "ok", "checks": checks}, ensure_ascii=False))
        finally:
            browser.close()


def expect_text(page, text):
    page.get_by_text(text, exact=False).first.wait_for(timeout=20_000)


def wait_for_api_ready(page, supabase_url):
    project_ref = supabase_url.split("//", 1)[1].split(".", 1)[0]
    page.wait_for_function(
        """
        (projectRef) => {
          return document.cookie
            .split(";")
            .map((item) => item.trim())
            .some((item) => item.startsWith(`sb-${projectRef}-auth-token=`));
        }
        """,
        arg=project_ref,
        timeout=20_000,
    )


def create_blank_project(page):
    return page.evaluate(
        """
        async () => {
          const response = await fetch("/api/projects", {
            method: "POST",
            credentials: "include",
            headers: { "content-type": "application/json" }
          });
          const body = await response.json();
          if (!response.ok) throw new Error(JSON.stringify(body));
          return body.id;
        }
        """
    )


def delete_project(page, project_id):
    page.evaluate(
        """
        async (projectId) => {
          await fetch(`/api/projects/${projectId}`, {
            method: "DELETE",
            credentials: "include",
            headers: { "content-type": "application/json" }
          });
        }
        """,
        project_id
    )


def create_pending_task_fixture(page, supabase_url, supabase_key, project_id):
    return page.evaluate(
        """
        async ({ supabaseUrl, supabaseKey, projectId }) => {
          function session() {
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

          async function api(path, options = {}) {
            const response = await fetch(path, {
              credentials: "include",
              ...options,
              headers: {
                "content-type": "application/json",
                ...(options.headers || {})
              }
            });
            const body = await response.json();
            if (!response.ok) throw new Error(JSON.stringify(body));
            return body;
          }

          async function supabaseRest(path, options = {}) {
            const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
              ...options,
              headers: {
                apikey: supabaseKey,
                authorization: `Bearer ${session().access_token}`,
                "content-type": "application/json",
                prefer: "return=representation",
                ...(options.headers || {})
              }
            });
            const text = await response.text();
            const body = text ? JSON.parse(text) : null;
            if (!response.ok) throw new Error(JSON.stringify(body));
            return body;
          }

          const conversation = await api(`/api/projects/${projectId}/conversations`, {
            method: "POST",
            body: JSON.stringify({ title: "任务状态测试", thinkingMode: false })
          });
          const message = await supabaseRest("messages?select=*", {
            method: "POST",
            body: JSON.stringify({
              owner_id: conversation.owner_id,
              conversation_id: conversation.id,
              role: "assistant",
              content: "",
              model: null,
              thinking_content: null,
              thinking_seconds: null
            })
          });
          const task = await supabaseRest("generation_tasks?select=*", {
            method: "POST",
            body: JSON.stringify({
              owner_id: conversation.owner_id,
              project_id: projectId,
              conversation_id: conversation.id,
              message_id: message[0].id,
              status: "pending",
              model: "gpt-image-2-vip",
              thinking_mode: false,
              prompt: "frontend smoke pending task",
              input_refs: { modelParams: { size: "1024x1024" }, assetName: "Smoke" },
              provider: "laozhang",
              estimated_seconds: 120
            })
          });
          return task[0].id;
        }
        """,
        {"supabaseUrl": supabase_url, "supabaseKey": supabase_key, "projectId": project_id}
    )


if __name__ == "__main__":
    main()
