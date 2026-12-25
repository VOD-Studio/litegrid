import type { AdminDTO } from "@entities/admin/model/types";
import { apiRequest } from "@shared/api/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LoginFormValues } from "../model/schema";

export const authKeys = {
	me: () => ["auth", "me"] as const,
};

export function fetchMe(): Promise<AdminDTO> {
	return apiRequest<AdminDTO>("/api/v1/auth/me");
}

export function useMe() {
	return useQuery({
		queryKey: authKeys.me(),
		queryFn: fetchMe,
		retry: false,
		staleTime: 60_000,
	});
}

export function useLogin() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: LoginFormValues) =>
			apiRequest<AdminDTO>("/api/v1/auth/login", {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: (admin) => {
			qc.clear();
			qc.setQueryData(authKeys.me(), admin);
		},
	});
}

export function useLogout() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: () => apiRequest<void>("/api/v1/auth/logout", { method: "POST" }),
		onSettled: () => {
			qc.removeQueries({ queryKey: authKeys.me() });
			qc.clear();
		},
	});
}

export function useChangeMyPassword() {
	return useMutation({
		mutationFn: (body: { old_password: string; new_password: string }) =>
			apiRequest<void>("/api/v1/auth/change-password", {
				method: "POST",
				body: JSON.stringify(body),
			}),
	});
}
