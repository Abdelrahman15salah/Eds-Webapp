import { api } from "./api";

type UploadLink = { method: string; url: string; headers: Record<string, string> };

// Sends the file straight to storage with a signed link. XHR (not fetch) so we can show progress.
export const putToStorage = (link: UploadLink, file: File, onProgress?: (percent: number) => void) =>
  new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(link.method || "PUT", link.url);
    for (const [k, v] of Object.entries(link.headers ?? {})) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(`The upload was refused (${x.status}).`)));
    x.onerror = () => reject(new Error("The upload could not reach the server. Check your connection and try again."));
    x.send(file);
  });

// The browser never knows the real content type of some files (STL, PLY, DICOM, OBJ), so we send the type the server expects.
const MIME: Record<string, string> = {
  stl: "model/stl", ply: "model/ply", obj: "model/obj", dcm: "application/dicom", zip: "application/zip", pdf: "application/pdf",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", heic: "image/heic",
};
export const extOf = (name: string) => (/\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1] ?? "").toLowerCase();
export const mimeFor = (file: File) => MIME[extOf(file.name)] ?? (file.type || "application/octet-stream");

// The three steps for a Lab case file: ask for a link, upload, confirm.
export async function addCaseFile(caseId: string, category: string, file: File, onProgress?: (p: number) => void) {
  const made = await api.post<{ file: { id: string }; upload: UploadLink }>(`/lab/cases/${caseId}/files`, {
    category,
    fileName: file.name,
    mimeType: mimeFor(file),
    size: file.size,
  });
  await putToStorage({ ...made.upload, headers: { ...made.upload.headers, "Content-Type": mimeFor(file) } }, file, onProgress);
  await api.post(`/lab/cases/${caseId}/files/${made.file.id}/complete`);
  return made.file.id;
}

// A short-lived signed link for one file of a case.
export const caseFileUrl = (caseId: string, fileId: string) =>
  api.get<{ url: string; fileName: string }>(`/lab/cases/${caseId}/files/${fileId}/access`);
