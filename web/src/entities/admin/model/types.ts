/** 管理员角色 */
export type AdminRole = "super_admin" | "admin";

/** 管理员实体 DTO */
export interface AdminDTO {
	id: string;
	username: string;
	display_name: string;
	role: AdminRole;
	disabled: boolean;
	created_at: string;
	updated_at: string;
}
