import { apiUrl } from "./config.js";

async function request(url, options) {
  const response = await fetch(apiUrl(url), options);
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    throw new Error(body?.error || `Request failed with status ${response.status}`);
  }
  return body;
}

export async function getSavedTracks() {
  const body = await request("/api/saved");
  return body.saved || [];
}

export function uploadTrack(file) {
  const formData = new FormData();
  formData.append("audio", file);
  return request("/upload", { method: "POST", body: formData });
}

export function selectSavedTrack(id) {
  return request(`/api/saved/${encodeURIComponent(id)}/set-current`, { method: "POST" });
}

export function removeSavedTrack(id) {
  return request(`/api/saved/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function toggleTrackLike(id, name) {
  return request(`/api/saved/${encodeURIComponent(id)}/like`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}
