/** 系统账号角色：super_admin（超管）、admin（管理员）、member（普通用户） */
export type AdminRole = "super_admin" | "admin" | "member";

/** 项目简要信息（用于管理员管理范围与普通用户参与项目展示） */
export interface ProjectBriefDTO {
	id: string;
	title: string;
}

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
	/** 管理员负责的项目列表，或普通用户参与的项目列表 */
	projects?: ProjectBriefDTO[];
	created_at: string;
	updated_at: string;
}
