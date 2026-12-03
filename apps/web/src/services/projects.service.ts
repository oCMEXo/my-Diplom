import type {
  BranchList,
  BranchSwitchResult,
  CreateProjectInput,
  ImportResult,
  InviteLink,
  InvitePreview,
  InviteRole,
  Project,
  ProjectWithMembers,
} from "@collab/shared";
import { api, path } from "../lib/api";

export const projectsService = {
  list: () => api.get<Project[]>("/projects"),
  get: (projectId: string) => api.get<ProjectWithMembers>(path`/projects/${projectId}`),
  create: (input: CreateProjectInput) => api.post<Project>("/projects", input),
  remove: (projectId: string) => api.delete<void>(path`/projects/${projectId}`),
  exportZip: (projectId: string) => api.download(path`/projects/${projectId}/export`),

  regenerateInvite: (projectId: string) => api.post<InviteLink>(path`/projects/${projectId}/invite/regenerate`),
  setInviteRole: (projectId: string, role: InviteRole) => api.patch<InviteLink>(path`/projects/${projectId}/invite`, { role }),
  invitePreview: (code: string) => api.get<InvitePreview>(path`/join/${code}`),
  joinByInvite: (code: string) => api.post<Project>(path`/join/${code}`),

  inviteMember: (projectId: string, email: string, role: InviteRole) =>
    api.post<void>(path`/projects/${projectId}/members`, { email, role }),
  setMemberRole: (projectId: string, userId: string, role: InviteRole) =>
    api.patch<void>(path`/projects/${projectId}/members/${userId}`, { role }),
  removeMember: (projectId: string, userId: string) => api.delete<void>(path`/projects/${projectId}/members/${userId}`),

  importGithub: (projectId: string, url: string) => api.post<ImportResult>(path`/projects/${projectId}/import/github`, { url }),
  branches: (projectId: string) => api.get<BranchList>(path`/projects/${projectId}/branches`),
  switchBranch: (projectId: string, name: string) => api.post<BranchSwitchResult>(path`/projects/${projectId}/branch`, { name }),
};
