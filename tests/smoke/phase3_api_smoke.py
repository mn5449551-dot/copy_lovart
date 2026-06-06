import json
import os
from playwright.sync_api import sync_playwright


BASE_URL = os.environ.get("LOVART_BASE_URL", "http://127.0.0.1:3001")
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

    if env.get("LOVART_DISABLE_GENERATION_BACKGROUND") != "1":
      raise RuntimeError("set_LOVART_DISABLE_GENERATION_BACKGROUND_1_for_smoke")

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": 1366, "height": 900})

        try:
            page.goto(BASE_URL, wait_until="networkidle")
            page.get_by_text("已保存").wait_for(timeout=20_000)
            result = page.evaluate(
                """
                async ({ supabaseUrl, supabaseKey }) => {
                  const checks = [];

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
                    return { status: response.status, body };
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
                    return {
                      status: response.status,
                      body: text ? JSON.parse(text) : null
                    };
                  }

                  function session() {
                    const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
                    const raw = document.cookie
                      .split(";")
                      .map((item) => item.trim())
                      .find((item) => item.startsWith(`sb-${projectRef}-auth-token=`));

                    if (!raw) {
                      throw new Error(JSON.stringify({ label: "missing auth cookie" }));
                    }

                    const value = decodeURIComponent(raw.split("=").slice(1).join("="));
                    const json = value.startsWith("base64-") ? atob(value.slice(7)) : value;
                    return JSON.parse(json);
                  }

                  async function uploadGeneratedFixture(path) {
                    const pngBase64 =
                      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
                    const bytes = Uint8Array.from(atob(pngBase64), (char) =>
                      char.charCodeAt(0)
                    );
                    const response = await fetch(
                      `${supabaseUrl}/storage/v1/object/generated/${path}`,
                      {
                        method: "POST",
                        headers: {
                          apikey: supabaseKey,
                          authorization: `Bearer ${session().access_token}`,
                          "content-type": "image/png",
                          "x-upsert": "true"
                        },
                        body: bytes
                      }
                    );

                    return { status: response.status };
                  }

                  function assert(condition, label, details = {}) {
                    if (!condition) {
                      throw new Error(JSON.stringify({ label, details }));
                    }
                    checks.push(label);
                  }

                  const blank = await api("/api/projects", { method: "POST" });
                  assert(blank.status === 201 && blank.body.id, "create blank project");
                  const blankProjectId = blank.body.id;

                  const listed = await api("/api/projects?limit=10");
                  assert(
                    listed.status === 200 &&
                      listed.body.items.some((project) => project.id === blankProjectId),
                    "list projects includes blank project"
                  );

                  const fromMessage = await api("/api/projects/from-message", {
                    method: "POST",
                    body: JSON.stringify({
                      text: "只是聊天，不要生成图片，请回复一句确认",
                      attachmentPaths: [],
                      referenceElementIds: [],
                      model: "gpt-image-2-vip",
                      thinkingMode: true
                    })
                  });
                  assert(
                    fromMessage.status === 201 &&
                      fromMessage.body.project?.id &&
                      fromMessage.body.conversation?.id &&
                      fromMessage.body.userMessage?.content === "只是聊天，不要生成图片，请回复一句确认" &&
                      fromMessage.body.assistantMessage?.role === "assistant" &&
                      fromMessage.body.task === null,
                    "from-message text turn"
                  );

                  const projectId = fromMessage.body.project.id;
                  const conversationId = fromMessage.body.conversation.id;

                  const detail = await api(`/api/projects/${projectId}`);
                  assert(
                    detail.status === 200 &&
                      detail.body.project.id === projectId &&
                      detail.body.conversations.length >= 1 &&
                      Array.isArray(detail.body.canvasElements),
                    "project detail"
                  );

                  const patched = await api(`/api/projects/${projectId}`, {
                    method: "PATCH",
                    body: JSON.stringify({ title: "Smoke Rename", canvasBackground: "#FFFFFF" })
                  });
                  assert(
                    patched.status === 200 &&
                      patched.body.title === "Smoke Rename" &&
                      patched.body.canvas_background === "#FFFFFF",
                    "patch project"
                  );

                  const uploadSign = await api("/api/uploads/sign", {
                    method: "POST",
                    body: JSON.stringify({
                      fileName: "smoke.png",
                      mimeType: "image/png",
                      fileSize: 67
                    })
                  });
                  assert(
                    uploadSign.status === 201 &&
                      uploadSign.body.bucket === "attachments" &&
                      uploadSign.body.path.startsWith(`${uploadSign.body.path.split("/")[0]}/attachments/`),
                    "upload sign"
                  );

                  const uploadReject = await api("/api/uploads/sign", {
                    method: "POST",
                    body: JSON.stringify({
                      fileName: "smoke.gif",
                      mimeType: "image/gif",
                      fileSize: 67
                    })
                  });
                  assert(
                    uploadReject.status === 400 &&
                      uploadReject.body.error.code === "invalid_upload_type",
                    "upload rejects invalid mime"
                  );

                  const ownerId = fromMessage.body.project.owner_id;
                  const pendingAssistant = await supabaseRest("messages?select=*", {
                    method: "POST",
                    body: JSON.stringify({
                      owner_id: ownerId,
                      conversation_id: conversationId,
                      role: "assistant",
                      content: "",
                      model: null,
                      thinking_content: null,
                      thinking_seconds: null
                    })
                  });
                  assert(
                    pendingAssistant.status === 201 && pendingAssistant.body.length === 1,
                    "insert pending task assistant fixture"
                  );

                  const pendingTask = await supabaseRest("generation_tasks?select=*", {
                    method: "POST",
                    body: JSON.stringify({
                      owner_id: ownerId,
                      project_id: projectId,
                      conversation_id: conversationId,
                      message_id: pendingAssistant.body[0].id,
                      status: "pending",
                      model: "gpt-image-2-vip",
                      thinking_mode: false,
                      prompt: "smoke prompt",
                      input_refs: { modelParams: { size: "1024x1024" }, assetName: "Smoke task" },
                      provider: "laozhang",
                      estimated_seconds: 120
                    })
                  });
                  assert(
                    pendingTask.status === 201 && pendingTask.body.length === 1,
                    "insert pending task fixture"
                  );
                  const pendingTaskId = pendingTask.body[0].id;

                  const polledTask = await api(`/api/tasks/${pendingTaskId}`);
                  assert(
                    polledTask.status === 200 &&
                      polledTask.body.id === pendingTaskId &&
                      polledTask.body.status === "pending",
                    "poll pending task"
                  );

                  const canceledTask = await api(`/api/tasks/${pendingTaskId}/cancel`, {
                    method: "POST"
                  });
                  assert(
                    canceledTask.status === 200 &&
                      canceledTask.body.id === pendingTaskId &&
                      canceledTask.body.status === "canceled",
                    "cancel task"
                  );

                  const failedAssistant = await supabaseRest("messages?select=*", {
                    method: "POST",
                    body: JSON.stringify({
                      owner_id: ownerId,
                      conversation_id: conversationId,
                      role: "assistant",
                      content: "",
                      model: null,
                      thinking_content: null,
                      thinking_seconds: null
                    })
                  });
                  assert(
                    failedAssistant.status === 201 && failedAssistant.body.length === 1,
                    "insert failed task assistant fixture"
                  );

                  const failedTask = await supabaseRest("generation_tasks?select=*", {
                    method: "POST",
                    body: JSON.stringify({
                      owner_id: ownerId,
                      project_id: projectId,
                      conversation_id: conversationId,
                      message_id: failedAssistant.body[0].id,
                      status: "failed",
                      model: "gpt-image-2-vip",
                      thinking_mode: true,
                      prompt: "locked retry prompt",
                      input_refs: { modelParams: { size: "1024x1024" }, assetName: "Retry smoke" },
                      provider: "laozhang",
                      estimated_seconds: 120,
                      error_code: "provider_error",
                      error_message: "fixture failed",
                      finished_at: new Date().toISOString()
                    })
                  });
                  assert(
                    failedTask.status === 201 && failedTask.body.length === 1,
                    "insert failed task fixture"
                  );

                  const retryTask = await api(`/api/tasks/${failedTask.body[0].id}/retry`, {
                    method: "POST"
                  });
                  assert(
                    retryTask.status === 201 &&
                      retryTask.body.originalTask.id === failedTask.body[0].id &&
                      retryTask.body.task.status === "pending" &&
                      retryTask.body.task.prompt === "locked retry prompt" &&
                      retryTask.body.assistantMessage.content === "",
                    "retry failed task"
                  );

                  const assetPath = `${ownerId}/generated/smoke-${Date.now()}.png`;
                  const fixtureUpload = await uploadGeneratedFixture(assetPath);
                  assert(
                    fixtureUpload.status === 200 || fixtureUpload.status === 201,
                    "upload generated fixture",
                    { status: fixtureUpload.status }
                  );

                  const insertedAsset = await supabaseRest("generated_assets?select=*", {
                    method: "POST",
                    body: JSON.stringify({
                      owner_id: ownerId,
                      project_id: projectId,
                      task_id: null,
                      name: "Smoke asset",
                      storage_path: assetPath,
                      mime_type: "image/png",
                      width: 1,
                      height: 1,
                      file_size: 67
                    })
                  });
                  assert(
                    insertedAsset.status === 201 &&
                      insertedAsset.body.length === 1 &&
                      insertedAsset.body[0].project_id === projectId,
                    "insert generated asset fixture"
                  );
                  const assetId = insertedAsset.body[0].id;

                  const assets = await api(`/api/projects/${projectId}/assets`);
                  assert(
                    assets.status === 200 &&
                      assets.body.some((asset) => asset.id === assetId),
                    "list project assets"
                  );

                  const download = await api(`/api/assets/${assetId}/download`);
                  assert(
                    download.status === 200 &&
                      download.body.assetId === assetId &&
                      download.body.fileName === "smoke-asset.png" &&
                      Boolean(download.body.signedUrl),
                    "asset download sign"
                  );

                  const createdElement = await api(`/api/projects/${projectId}/elements`, {
                    method: "POST",
                    body: JSON.stringify({ assetId, x: 7, y: 8 })
                  });
                  assert(
                    createdElement.status === 201 &&
                      createdElement.body.asset_id === assetId &&
                      createdElement.body.x === 7 &&
                      createdElement.body.y === 8,
                    "create canvas element"
                  );

                  const elementId = createdElement.body.id;
                  const patchedElement = await api(`/api/elements/${elementId}`, {
                    method: "PATCH",
                    body: JSON.stringify({ width: 12, height: 13, zIndex: 4 })
                  });
                  assert(
                    patchedElement.status === 200 &&
                      patchedElement.body.width === 12 &&
                      patchedElement.body.height === 13 &&
                      patchedElement.body.z_index === 4,
                    "patch canvas element"
                  );

                  const deletedElement = await api(`/api/elements/${elementId}`, {
                    method: "DELETE"
                  });
                  assert(
                    deletedElement.status === 200 &&
                      deletedElement.body.deletedId === elementId,
                    "delete canvas element"
                  );

                  const assetsAfterDelete = await api(`/api/projects/${projectId}/assets`);
                  assert(
                    assetsAfterDelete.status === 200 &&
                      assetsAfterDelete.body.some((asset) => asset.id === assetId),
                    "asset remains after element delete"
                  );

                  const putBack = await api(`/api/projects/${projectId}/elements`, {
                    method: "POST",
                    body: JSON.stringify({ assetId, x: 1, y: 2 })
                  });
                  assert(
                    putBack.status === 201 &&
                      putBack.body.id !== elementId &&
                      putBack.body.asset_id === assetId,
                    "put back creates new element"
                  );

                  await api(`/api/elements/${putBack.body.id}`, { method: "DELETE" });
                  await supabaseRest(`generated_assets?id=eq.${assetId}`, {
                    method: "DELETE",
                    headers: { prefer: "return=minimal" }
                  });

                  const createdConversation = await api(
                    `/api/projects/${projectId}/conversations`,
                    {
                      method: "POST",
                      body: JSON.stringify({ title: "Smoke Conversation", thinkingMode: false })
                    }
                  );
                  assert(
                    createdConversation.status === 201 &&
                      createdConversation.body.project_id === projectId,
                    "create conversation"
                  );

                  const conversations = await api(
                    `/api/projects/${projectId}/conversations?q=Smoke`
                  );
                  assert(
                    conversations.status === 200 &&
                      conversations.body.some(
                        (conversation) => conversation.title === "Smoke Conversation"
                      ),
                    "list conversations search"
                  );

                  const message = await api(`/api/conversations/${conversationId}/messages`, {
                    method: "POST",
                    body: JSON.stringify({
                      text: "继续聊天，不要生成图片",
                      attachmentPaths: [],
                      referenceElementIds: [],
                      model: "gpt-image-2-vip",
                      thinkingMode: false
                    })
                  });
                  assert(
                    message.status === 201 &&
                      message.body.userMessage.content === "继续聊天，不要生成图片" &&
                      message.body.assistantMessage?.role === "assistant" &&
                      message.body.task === null,
                    "create text message turn"
                  );

                  const messages = await api(`/api/conversations/${conversationId}/messages`);
                  assert(
                    messages.status === 200 && messages.body.length >= 2,
                    "list messages"
                  );

                  const deleted = await api(`/api/projects/${projectId}`, { method: "DELETE" });
                  assert(
                    deleted.status === 200 &&
                      deleted.body.project.deleted_at &&
                      deleted.body.restoreExpiresAt,
                    "delete project"
                  );

                  const restored = await api(`/api/projects/${projectId}/restore`, {
                    method: "POST"
                  });
                  assert(
                    restored.status === 200 && restored.body.deleted_at === null,
                    "restore project"
                  );

                  const batchDeleted = await api("/api/projects/batch-delete", {
                    method: "POST",
                    body: JSON.stringify({ ids: [blankProjectId, projectId] })
                  });
                  assert(
                    batchDeleted.status === 200 &&
                      batchDeleted.body.deletedIds.includes(blankProjectId) &&
                      batchDeleted.body.deletedIds.includes(projectId),
                    "batch delete"
                  );

                  const batchRestored = await api("/api/projects/batch-restore", {
                    method: "POST",
                    body: JSON.stringify({ ids: [blankProjectId, projectId] })
                  });
                  assert(
                    batchRestored.status === 200 &&
                      batchRestored.body.restoredIds.includes(blankProjectId) &&
                      batchRestored.body.restoredIds.includes(projectId),
                    "batch restore"
                  );

                  await api("/api/projects/batch-delete", {
                    method: "POST",
                    body: JSON.stringify({ ids: [blankProjectId, projectId] })
                  });

                  return { checks };
                }
                """,
                {"supabaseUrl": supabase_url, "supabaseKey": supabase_key}
            )
            print(json.dumps({"status": "ok", **result}, ensure_ascii=False))
        finally:
            browser.close()


if __name__ == "__main__":
    main()
