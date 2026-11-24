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

// What the file picker may accept for study materials (videos need the video service, which is not wired into this screen yet).
export const MATERIAL_ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.zip";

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

export { extOf };

// "2026-12-01T18:30" from a datetime-local box, as the full ISO time the server expects.
export const localToIso = (v: string) => new Date(v).toISOString();
