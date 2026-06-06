import { describe, expect, it } from "vitest";
import { InMemoryLovartRepository } from "@/lib/api/test-repository";
import {
  batchRestoreProjects,
  createBlankProject,
  deleteProject,
  getProjectDetail,
  listProjects,
  restoreProject,
  updateProject
} from "@/lib/api/projects-service";

describe("projects service", () => {
  it("creates blank projects for the current owner and lists only non-deleted owner rows", async () => {
    const repository = new InMemoryLovartRepository();
    const ownerA = "owner-a";
    const ownerB = "owner-b";

    const projectA = await createBlankProject(repository, ownerA);
    await createBlankProject(repository, ownerB);
    await deleteProject(repository, ownerA, projectA.id, new Date("2026-06-05T10:00:00.000Z"));

    const listedA = await listProjects(repository, ownerA, { limit: 10 });
    const listedB = await listProjects(repository, ownerB, { limit: 10 });

    expect(listedA.items).toHaveLength(0);
    expect(listedB.items).toHaveLength(1);
    expect(listedB.items[0].owner_id).toBe(ownerB);
  });

  it("updates title and background only after explicit owner validation", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");

    await expect(
      updateProject(repository, "owner-b", project.id, { title: "Nope" })
    ).rejects.toMatchObject({ code: "not_found", status: 404 });

    const updated = await updateProject(repository, "owner-a", project.id, {
      title: "  Launch Poster  ",
      canvasBackground: "#FFFFFF"
    });

    expect(updated.title).toBe("Launch Poster");
    expect(updated.canvas_background).toBe("#FFFFFF");
  });

  it("rejects invalid patch values with stable business codes", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");

    await expect(
      updateProject(repository, "owner-a", project.id, {})
    ).rejects.toMatchObject({ code: "invalid_patch", status: 400 });

    await expect(
      updateProject(repository, "owner-a", project.id, { title: " ".repeat(4) })
    ).rejects.toMatchObject({ code: "invalid_title", status: 400 });

    await expect(
      updateProject(repository, "owner-a", project.id, { canvasBackground: "red" })
    ).rejects.toMatchObject({ code: "invalid_canvas_background", status: 400 });
  });

  it("restores deleted projects only inside the undo window", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const deleted = await deleteProject(
      repository,
      "owner-a",
      project.id,
      new Date("2026-06-05T10:00:00.000Z")
    );

    expect(deleted.deleted_at).toBe("2026-06-05T10:00:00.000Z");

    const restored = await restoreProject(
      repository,
      "owner-a",
      project.id,
      new Date("2026-06-05T10:00:04.000Z")
    );

    expect(restored.deleted_at).toBeNull();

    await deleteProject(repository, "owner-a", project.id, new Date("2026-06-05T10:00:10.000Z"));
    await expect(
      restoreProject(repository, "owner-a", project.id, new Date("2026-06-05T10:00:16.000Z"))
    ).rejects.toMatchObject({ code: "restore_expired", status: 410 });
  });

  it("cancels active generation tasks when a project is soft-deleted", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await repository.createConversation({
      owner_id: "owner-a",
      project_id: project.id,
      title: null,
      thinking_mode: false
    });
    const message = await repository.createMessage({
      owner_id: "owner-a",
      conversation_id: conversation.id,
      role: "assistant",
      content: "",
      model: null,
      thinking_content: null,
      thinking_seconds: null
    });
    const task = await repository.createGenerationTask({
      owner_id: "owner-a",
      project_id: project.id,
      conversation_id: conversation.id,
      message_id: message.id,
      status: "pending",
      model: "gpt-image-2-vip",
      thinking_mode: false,
      prompt: "生成海报",
      input_refs: {},
      provider: "laozhang",
      estimated_seconds: 120
    });

    await deleteProject(
      repository,
      "owner-a",
      project.id,
      new Date("2026-06-05T10:00:00.000Z")
    );
    const canceled = await repository.findGenerationTaskByOwner("owner-a", task.id);

    expect(canceled).toMatchObject({
      status: "canceled",
      error_code: "project_deleted"
    });
    await expect(repository.listMessages("owner-a", conversation.id)).resolves.toMatchObject([
      {
        id: message.id,
        content: "已取消"
      }
    ]);

    await restoreProject(
      repository,
      "owner-a",
      project.id,
      new Date("2026-06-05T10:00:04.000Z")
    );
    const afterRestore = await repository.findGenerationTaskByOwner("owner-a", task.id);

    expect(afterRestore?.status).toBe("canceled");
  });

  it("does not overwrite a terminal active task when project deletion loses the status CAS", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await repository.createConversation({
      owner_id: "owner-a",
      project_id: project.id,
      title: null,
      thinking_mode: false
    });
    const message = await repository.createMessage({
      owner_id: "owner-a",
      conversation_id: conversation.id,
      role: "assistant",
      content: "",
      model: null,
      thinking_content: null,
      thinking_seconds: null
    });
    const task = await repository.createGenerationTask({
      owner_id: "owner-a",
      project_id: project.id,
      conversation_id: conversation.id,
      message_id: message.id,
      status: "pending",
      model: "gpt-image-2-vip",
      thinking_mode: false,
      prompt: "生成海报",
      input_refs: {},
      provider: "laozhang",
      estimated_seconds: 120
    });
    const originalUpdate = repository.updateGenerationTask.bind(repository);
    const originalCas = repository.updateGenerationTaskIfStatus.bind(repository);
    let injectedRace = false;

    async function injectTerminalRace() {
      if (injectedRace) {
        return;
      }

      injectedRace = true;
      await originalUpdate("owner-a", task.id, {
        status: "failed",
        error_code: "timeout",
        error_message: "Generation timed out",
        finished_at: "2026-06-05T10:10:00.000Z"
      });
      await repository.updateMessage("owner-a", message.id, {
        content: "生成超时，请重试",
        model: null
      });
    }

    repository.updateGenerationTask = async (owner, id, patch) => {
      if (id === task.id && patch.status === "canceled") {
        await injectTerminalRace();
      }

      return originalUpdate(owner, id, patch);
    };
    repository.updateGenerationTaskIfStatus = async (owner, id, expected, patch) => {
      if (id === task.id && patch.status === "canceled") {
        await injectTerminalRace();
      }

      return originalCas(owner, id, expected, patch);
    };

    await deleteProject(
      repository,
      "owner-a",
      project.id,
      new Date("2026-06-05T10:00:00.000Z")
    );
    const finalTask = await repository.findGenerationTaskByOwner("owner-a", task.id);
    const messages = await repository.listMessages("owner-a", conversation.id);

    expect(finalTask).toMatchObject({ status: "failed", error_code: "timeout" });
    expect(messages.at(-1)?.content).toBe("生成超时，请重试");
  });

  it("batch restores only projects owned by the current user", async () => {
    const repository = new InMemoryLovartRepository();
    const ownerProject = await createBlankProject(repository, "owner-a");
    const otherProject = await createBlankProject(repository, "owner-b");

    await deleteProject(repository, "owner-a", ownerProject.id, new Date("2026-06-05T10:00:00.000Z"));
    await deleteProject(repository, "owner-b", otherProject.id, new Date("2026-06-05T10:00:00.000Z"));

    const result = await batchRestoreProjects(repository, "owner-a", [ownerProject.id, otherProject.id], new Date("2026-06-05T10:00:03.000Z"));

    expect(result.restoredIds).toEqual([ownerProject.id]);
    expect(result.restoredProjects).toMatchObject([
      {
        id: ownerProject.id,
        owner_id: "owner-a",
        deleted_at: null
      }
    ]);
    await expect(getProjectDetail(repository, "owner-a", otherProject.id)).rejects.toMatchObject({
      code: "not_found"
    });
  });
});
