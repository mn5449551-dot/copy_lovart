// Thrown when the server answers the download with an HTTP error (most often an
// expired signed URL). Callers should surface a notice rather than silently
// opening a new tab to the same failing URL.
export class DownloadError extends Error {
  constructor(public readonly status: number) {
    super(`download_failed_${status}`);
    this.name = "DownloadError";
  }
}

// Force a download with a specific filename. `window.open` / a bare anchor let
// the storage server decide the name; fetching the blob and using a download
// anchor lets us honor the PRD "项目名_图片名" filename instead.
export async function downloadFromUrl(url: string, fileName: string) {
  let response: Response;

  try {
    response = await fetch(url);
  } catch {
    // The resource was unreachable (network down or a CORS preflight rejection).
    // A direct open can still let the user save it manually, so fall back.
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }

  if (!response.ok) {
    // The server answered with an error — opening it in a new tab would just show
    // another error page. Report it so the caller can prompt a re-sign/retry.
    throw new DownloadError(response.status);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);

  try {
    triggerAnchorDownload(objectUrl, fileName);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function triggerAnchorDownload(href: string, fileName: string) {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = fileName;
  anchor.rel = "noopener noreferrer";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
