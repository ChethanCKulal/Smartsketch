const API = "/api";

async function parseJson(res) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new Error(text || `Request failed (${res.status})`);
  }
}

export async function recognizeDiagram({ file, diagramType, autoDetect }) {
  const body = new FormData();
  body.append("image", file);
  body.append("diagram_type", diagramType || "auto");
  body.append("auto_detect", autoDetect ? "true" : "false");
  let res;
  try {
    res = await fetch(`${API}/recognize`, { method: "POST", body });
  } catch {
    // fetch only rejects when no response arrived at all: a stopped backend, or
    // an upload the server dropped before answering.
    throw new Error(
      "Could not reach the recognition server. Check that the backend is running, then try again."
    );
  }
  const data = await parseJson(res);
  if (!res.ok) {
    throw new Error(data.error || data.message || "Recognition failed.");
  }
  return data;
}

async function postJson(path, payload) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    // No response at all: the backend is stopped or unreachable.
    throw new Error(
      "Could not reach the backend. Check that it is running, then try again."
    );
  }
  const data = await parseJson(res);
  if (!res.ok) {
    const error = new Error(data.error || "The request failed.");
    error.payload = data;
    throw error;
  }
  return data;
}

/** Generate a diagram from a written description (deterministic, no model call). */
export function generateDiagram({ description, diagramType = "er" }) {
  return postJson("/generate-diagram", {
    description,
    diagram_type: diagramType,
  });
}

/**
 * Ask the backend to validate a diagram. `apply` is "none", "safe" (structural
 * fixes only) or "confirmed" (also removes connectors whose endpoints are gone).
 */
export function requestValidation({ diagram, apply = "none" }) {
  return postJson("/validate", { diagram, apply });
}

export async function healthCheck() {
  try {
    const res = await fetch(`${API}/health`);
    return await parseJson(res);
  } catch {
    return { ok: false, error: "Backend unreachable" };
  }
}
