/** Browser download helper shared by document save and the image exports. */

export function download(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  // Firefox only follows the click when the link is in the document.
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadJson(filename, data) {
  download(filename, new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
}

/**
 * Write a document file, asking the user where to put it when the browser can.
 *
 * A plain download always lands in the Downloads folder under a generated name;
 * `showSaveFilePicker` opens the real "Save as" dialog so the file can be named
 * and placed. Browsers without it fall back to the download.
 */
export async function saveDocumentFile(filename, data) {
  const text = JSON.stringify(data, null, 2);
  if (typeof window === "undefined" || typeof window.showSaveFilePicker !== "function") {
    download(filename, new Blob([text], { type: "application/json" }));
    return "download";
  }
  const handle = await window.showSaveFilePicker({
    suggestedName: filename,
    types: [{ description: "SketchCanvas document", accept: { "application/json": [".json"] } }],
  });
  const writable = await handle.createWritable();
  await writable.write(text);
  await writable.close();
  return "picker";
}

/** Strip characters that browsers refuse in a download name. */
export function safeFileName(name, fallback = "sketchcanvas") {
  const cleaned = String(name || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}
