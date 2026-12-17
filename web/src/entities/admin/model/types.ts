/** 系统账号角色：super_admin（超管）、admin（管理员）、member（普通用户） */
export type AdminRole = "super_admin" | "admin" | "member";

/** 系统账号实体 DTO */
export interface AdminDTO {
	id: string;
	username: string;
	display_name: string;
	department?: string;
	phone?: string;
	has_pin?: boolean;
	role: AdminRole;
	disabled: boolean;
	created_at: string;
	updated_at: string;
}
