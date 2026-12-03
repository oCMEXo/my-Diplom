import type { CreateFileInput, FileRecord, FileVersion, FileVersionContent, SearchResult, TrashedFile } from "@collab/shared";
import { api, path } from "../lib/api";

const versionsPath = (projectId: string, fileId: string) => path`/projects/${projectId}/files/${fileId}/versions`;

export const filesService = {
  list: (projectId: string) => api.get<FileRecord[]>(path`/projects/${projectId}/files`),
  create: (projectId: string, input: CreateFileInput) => api.post<FileRecord>(path`/projects/${projectId}/files`, input),
  rename: (projectId: string, fileId: string, newPath: string) => api.patch<FileRecord>(path`/projects/${projectId}/files/${fileId}`, { path: newPath }),
  setLanguage: (projectId: string, fileId: string, language: string | null) =>
    api.patch<FileRecord>(path`/projects/${projectId}/files/${fileId}`, { language }),
  moveToTrash: (projectId: string, fileId: string) => api.delete<void>(path`/projects/${projectId}/files/${fileId}`),

  trash: (projectId: string) => api.get<TrashedFile[]>(path`/projects/${projectId}/files/trash`),
  restore: (projectId: string, fileId: string) => api.post<FileRecord>(path`/projects/${projectId}/files/${fileId}/restore`),
  deleteForever: (projectId: string, fileId: string) => api.delete<void>(path`/projects/${projectId}/files/${fileId}/permanent`),

  versions: (projectId: string, fileId: string) => api.get<FileVersion[]>(versionsPath(projectId, fileId)),
  version: (projectId: string, fileId: string, versionId: string) =>
    api.get<FileVersionContent>(versionsPath(projectId, fileId) + path`/${versionId}`),
  restoreVersion: (projectId: string, fileId: string, versionId: string) =>
    api.post<void>(versionsPath(projectId, fileId) + path`/${versionId}/restore`),

  search: (projectId: string, term: string) =>
    api.get<SearchResult>(path`/projects/${projectId}/search?q=${term}`),
};
