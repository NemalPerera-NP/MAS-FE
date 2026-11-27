export const API = (window.HVAC_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

let evaluatorKey = "";

export function setEvaluatorKey(key) {
  evaluatorKey = key.trim();
}

function errorMessage(detail) {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail.map(item => {
      if (typeof item === "string") return item;
      if (!item || typeof item !== "object") return String(item);
      const location = Array.isArray(item.loc) ? item.loc.filter(part => part !== "body").join(".") : "";
      return [location, item.msg || item.message || JSON.stringify(item)].filter(Boolean).join(": ");
    }).join("; ");
  }
  if (detail && typeof detail === "object") return detail.message || JSON.stringify(detail);
  return "";
}

export async function request(path, options={}) {
  const headers = new Headers(options.headers);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (evaluatorKey) headers.set("Authorization", `Bearer ${evaluatorKey}`);
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers,
    redirect: "error",
    cache: "no-store",
  });
  const body = await response.text();
  let data;
  try { data = body ? JSON.parse(body) : {}; } catch { data = {detail: body || "Unexpected response"}; }
  if (!response.ok) {
    const error = new Error(errorMessage(data.detail) || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}
