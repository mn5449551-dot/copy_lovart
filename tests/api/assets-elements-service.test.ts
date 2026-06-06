import { describe, expect, it } from "vitest";
import {
  createCanvasElementFromAsset,
  deleteCanvasElement,
  getAssetDownload,
  listProjectAssets,
  updateCanvasElement
} from "@/lib/api/assets-elements-service";
import { InMemoryLovartRepository } from "@/lib/api/test-repository";
import { createBlankProject, deleteProject } from "@/lib/api/projects-service";

describe("assets and canvas elements service", () => {
  it("lists generated assets and creates put-back canvas elements from assets", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const asset = await repository.createGeneratedAsset({
      owner_id: "owner-a",
      project_id: project.id,
      task_id: null,
      name: "Hero image",
      storage_path: "owner-a/generated/hero.png",
      mime_type: "image/png",
      width: 1024,
      height: 768,
      file_size: 2048
    });

    const assets = await listProjectAssets(repository, "owner-a", project.id);
    const element = await createCanvasElementFromAsset(
      repository,
      "owner-a",
      project.id,
      {
        assetId: asset.id,
        x: 12,
        y: 24,
        zIndex: 3
      }
    );

    expect(assets).toEqual([asset]);
    expect(element).toMatchObject({
      owner_id: "owner-a",
      project_id: project.id,
      asset_id: asset.id,
      x: 12,
      y: 24,
      width: 1024,
      height: 768,
      z_index: 3
    });
  });

  it("updates and deletes canvas elements without deleting the generated asset", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const asset = await repository.createGeneratedAsset({
      owner_id: "owner-a",
      project_id: project.id,
      task_id: null,
      name: "Reusable image",
      storage_path: "owner-a/generated/reusable.png",
      mime_type: "image/png",
      width: 800,
      height: 600,
      file_size: 2048
    });
    const element = await createCanvasElementFromAsset(
      repository,
      "owner-a",
      project.id,
      { assetId: asset.id }
    );

    await expect(
      updateCanvasElement(repository, "owner-a", element.id, {})
    ).rejects.toMatchObject({ code: "invalid_patch", status: 400 });

    const updated = await updateCanvasElement(repository, "owner-a", element.id, {
      x: 30,
      y: 40,
      width: 400,
      height: 300,
      zIndex: 9
    });
    const deleted = await deleteCanvasElement(repository, "owner-a", element.id);
    const assets = await listProjectAssets(repository, "owner-a", project.id);
    const putBack = await createCanvasElementFromAsset(
      repository,
      "owner-a",
      project.id,
      { assetId: asset.id, x: 1, y: 2 }
    );

    expect(updated).toMatchObject({ x: 30, y: 40, width: 400, height: 300, z_index: 9 });
    expect(deleted.deletedId).toBe(element.id);
    expect(assets).toEqual([asset]);
    expect(putBack.id).not.toBe(element.id);
    expect(putBack.asset_id).toBe(asset.id);
  });

  it("rejects cross-owner asset and element access", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const asset = await repository.createGeneratedAsset({
      owner_id: "owner-a",
      project_id: project.id,
      task_id: null,
      name: "Private image",
      storage_path: "owner-a/generated/private.png",
      mime_type: "image/png",
      width: 800,
      height: 600,
      file_size: 2048
    });
    const element = await createCanvasElementFromAsset(
      repository,
      "owner-a",
      project.id,
      { assetId: asset.id }
    );

    await expect(
      createCanvasElementFromAsset(repository, "owner-b", project.id, {
        assetId: asset.id
      })
    ).rejects.toMatchObject({ code: "not_found", status: 404 });

    await expect(
      updateCanvasElement(repository, "owner-b", element.id, { x: 1 })
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
  });

  it("returns signed download metadata only for owned generated assets", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const asset = await repository.createGeneratedAsset({
      owner_id: "owner-a",
      project_id: project.id,
      task_id: null,
      name: "Download image",
      storage_path: "owner-a/generated/download.png",
      mime_type: "image/png",
      width: 800,
      height: 600,
      file_size: 2048
    });

    const result = await getAssetDownload(repository, "owner-a", asset.id);

    expect(result).toMatchObject({
      assetId: asset.id,
      fileName: "Untitled_Download_image.png",
      expiresIn: 3600
    });
    expect(result.signedUrl).toBeTruthy();

    await expect(getAssetDownload(repository, "owner-b", asset.id)).rejects.toMatchObject({
      code: "not_found",
      status: 404
    });
  });

  it("appends a sequence suffix to duplicate download filenames", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");

    async function makeAsset() {
      return repository.createGeneratedAsset({
        owner_id: "owner-a",
        project_id: project.id,
        task_id: null,
        name: "小狗",
        storage_path: "owner-a/generated/dog.png",
        mime_type: "image/png",
        width: 100,
        height: 100,
        file_size: 10
      });
    }

    const first = await makeAsset();
    const second = await makeAsset();
    const third = await makeAsset();

    expect((await getAssetDownload(repository, "owner-a", first.id)).fileName).toBe(
      "Untitled_小狗.png"
    );
    expect((await getAssetDownload(repository, "owner-a", second.id)).fileName).toBe(
      "Untitled_小狗_2.png"
    );
    expect((await getAssetDownload(repository, "owner-a", third.id)).fileName).toBe(
      "Untitled_小狗_3.png"
    );
  });

  it("rejects asset downloads and canvas mutations after project soft delete", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const asset = await repository.createGeneratedAsset({
      owner_id: "owner-a",
      project_id: project.id,
      task_id: null,
      name: "Deleted project image",
      storage_path: "owner-a/generated/deleted-project.png",
      mime_type: "image/png",
      width: 800,
      height: 600,
      file_size: 2048
    });
    const element = await createCanvasElementFromAsset(
      repository,
      "owner-a",
      project.id,
      { assetId: asset.id }
    );

    await deleteProject(repository, "owner-a", project.id);

    await expect(getAssetDownload(repository, "owner-a", asset.id)).rejects.toMatchObject({
      code: "not_found",
      status: 404
    });
    await expect(
      updateCanvasElement(repository, "owner-a", element.id, { x: 1 })
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
    await expect(
      deleteCanvasElement(repository, "owner-a", element.id)
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
  });
});
