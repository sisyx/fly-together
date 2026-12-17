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

export function uploadTrack(file, onProgress) {
  const formData = new FormData();
  formData.append("audio", file);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/upload"));
    xhr.responseType = "json";
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    });
    xhr.addEventListener("load", () => {
      const body = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else reject(new Error(body?.error || `Request failed with status ${xhr.status}`));
    });
    xhr.addEventListener("error", () => reject(new Error("Upload failed")));
    xhr.addEventListener("abort", () => reject(new Error("Upload cancelled")));
    xhr.send(formData);
  });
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
