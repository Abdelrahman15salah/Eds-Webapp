import * as tus from "tus-js-client";
import { api } from "./api";
import { extOf, mimeFor, putToStorage } from "./upload";
import type { ModuleLite, SubmissionFile } from "./academy";

export type ManagedModule = ModuleLite & { status: "draft" | "published"; course: { id: string; title: string; status: string } };

export type ManagedMaterial = {
  id: string;
  title: string;
  description: string;
  kind: "document" | "image" | "video";
  status: string;
  uploadStatus: string;
  allowDownload?: boolean;
  file?: { originalName: string; size: number };
  view?: { status: string; pageCount: number };
  video?: { status: string };
};

export type ManagedAssignment = {
  id: string;
  title: string;
  type: "mcq" | "file";
  status: "draft" | "published" | "archived";
  passMark: number;
  maxAttempts: number;
  isRequired: boolean;
  dueAt: string | null;
  questionCount?: number;
};

export type StudentRow = { student: { id: string; name: string; email: string }; required: number; passed: number; markedComplete: boolean; completed: boolean };

export type WaitingSubmission = {
  id: string;
  assignmentId: string;
  attemptNo: number;
  status: "submitted" | "graded";
  student: { id: string; name: string; email: string };
  assignment: { id: string; title: string; passMark: number };
  module: { id: string; title: string };
  courseId: string;
  files: SubmissionFile[];
  late: boolean;
  submittedAt: string | null;
  score: number | null;
  feedback: string | null;
};

// What the file picker may accept for study materials (documents, images and videos).
export const MATERIAL_ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.zip,.mp4,.m4v,.mov,.webm,.mkv";
export const VIDEO_EXT = ["mp4", "m4v", "mov", "webm", "mkv"];
export const isVideo = (f: File) => VIDEO_EXT.includes(extOf(f.name));

// Three steps: create the material, send the file straight to storage, then ask the server to verify it.
export async function addMaterial(moduleId: string, input: { title: string; description: string; allowDownload: boolean; publish: boolean; file: File }, onProgress?: (p: number) => void) {
  const { file } = input;
  const made = await api.post<{ material: { id: string }; upload: { method: string; url: string; headers: Record<string, string> } }>(`/modules/${moduleId}/materials`, {
    title: input.title,
    ...(input.description ? { description: input.description } : {}),
    kind: "file",
    allowDownload: input.allowDownload,
    status: input.publish ? "published" : "draft",
    fileName: file.name,
    mimeType: mimeFor(file),
    size: file.size,
  });
  await putToStorage({ ...made.upload, headers: { ...made.upload.headers, "Content-Type": mimeFor(file) } }, file, onProgress);
  await api.post(`/materials/${made.material.id}/complete`);
  return made.material.id;
}

type TusInfo = { endpoint: string; headers: Record<string, string> };

// Videos go to the video host in small resumable pieces (TUS), so a dropped connection continues where it stopped.
export async function addVideo(moduleId: string, input: { title: string; description: string; publish: boolean; allowDownload?: boolean; file: File }, onProgress?: (p: number) => void) {
  const { file } = input;
  const made = await api.post<{ material: { id: string }; upload: TusInfo }>(`/modules/${moduleId}/materials`, {
    title: input.title,
    ...(input.description ? { description: input.description } : {}),
    kind: "video",
    status: input.publish ? "published" : "draft",
    allowDownload: Boolean(input.allowDownload),
    fileName: file.name,
    mimeType: file.type || "video/mp4",
    size: file.size,
  });
  await new Promise<void>((resolve, reject) => {
    const up = new tus.Upload(file, {
      endpoint: made.upload.endpoint,
      headers: made.upload.headers,
      metadata: { filetype: file.type || "video/mp4", title: input.title },
      retryDelays: [0, 2000, 5000, 10000],
      removeFingerprintOnSuccess: true,
      onProgress: (sent, total) => onProgress?.(Math.round((sent / total) * 100)),
      onError: (e) => reject(new Error(e.message.includes("response") ? "The video upload was refused. Try again." : "The video upload was interrupted. Check your connection and try again.")),
      onSuccess: () => resolve(),
    });
    up.start();
  });
  await finishVideo(made.material.id);
  return made.material.id;
}

// Asks the server to check the upload. The video host may still be processing the file; that is not a failure.
export async function finishVideo(materialId: string) {
  try {
    await api.post(`/materials/${materialId}/complete`);
    return true;
  } catch {
    return false;
  }
}

export { extOf };

// "2026-12-01T18:30" from a datetime-local box, as the full ISO time the server expects.
export const localToIso = (v: string) => new Date(v).toISOString();
