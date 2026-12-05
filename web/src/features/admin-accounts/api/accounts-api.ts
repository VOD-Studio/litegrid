import type { AdminDTO } from "@entities/admin/model/types";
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
		mutationFn: (body: CreateAccountValues) =>
			apiRequest<AdminDTO>("/api/v1/admin/accounts", {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: accountKeys.list() });
		},
	});
}

export function useUpdateAccount() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: {
			id: string;
			display_name?: string;
			disabled?: boolean;
			new_password?: string;
		}) =>
			apiRequest<AdminDTO>(`/api/v1/admin/accounts/${input.id}`, {
				method: "PATCH",
				body: JSON.stringify({
					display_name: input.display_name,
					disabled: input.disabled,
					new_password: input.new_password,
				}),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: accountKeys.list() });
		},
	});
}
