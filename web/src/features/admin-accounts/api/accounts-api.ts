import type { AdminDTO, ProjectBriefDTO } from "@entities/admin/model/types";
import { apiRequest } from "@shared/api/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateAccountValues } from "../model/schema";

export const accountKeys = {
	list: () => ["admin", "accounts"] as const,
};

export function useAdminAccounts(enabled = true) {
	return useQuery({
		queryKey: accountKeys.list(),
		queryFn: async () => {
			const res = await apiRequest<{ items: AdminDTO[] }>("/api/v1/admin/accounts");
			return res.items;
		},
		enabled,
	});
}

export function useCreateAccount() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (
			body: CreateAccountValues & {
				department?: string;
				phone?: string;
				project_ids?: string[];
				member_ids?: string[];
			},
		) =>
			apiRequest<AdminDTO>("/api/v1/admin/accounts", {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: accountKeys.list() });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
		},
	});
}

export function useUpdateAccount() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: {
			id: string;
			display_name?: string;
			department?: string;
			phone?: string;
			role?: "admin" | "super_admin";
			disabled?: boolean;
			new_password?: string;
			project_ids?: string[];
			set_projects?: boolean;
			member_ids?: string[];
			set_members?: boolean;
		}) => {
			const { id, ...patch } = input;
			return apiRequest<AdminDTO>(`/api/v1/admin/accounts/${id}`, {
				method: "PATCH",
				body: JSON.stringify(patch),
			});
		},
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: accountKeys.list() });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
		},
	});
}

export function useSetAccountProjects() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: { id: string; project_ids: string[] }) =>
			apiRequest<{ projects: ProjectBriefDTO[] }>(
				`/api/v1/admin/accounts/${input.id}/projects`,
				{
					method: "PUT",
					body: JSON.stringify({ project_ids: input.project_ids }),
				},
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: accountKeys.list() });
		},
	});
}

export function useDeleteAccount() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (id: string) =>
			apiRequest<void>(`/api/v1/admin/accounts/${id}`, { method: "DELETE" }),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: accountKeys.list() });
		},
	});
}
