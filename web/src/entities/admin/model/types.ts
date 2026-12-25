/** 系统账号角色：super_admin（超管）、admin（管理员）、member（普通用户） */
export type AdminRole = "super_admin" | "admin" | "member";

/** 工作简要信息（用于管理员管理范围与普通用户参与工作展示） */
export interface ProjectBriefDTO {
	id: string;
	title: string;
}

/** 管理员负责管理的人员简要信息 */
export interface MemberBriefDTO {
	id: string;
	display_name: string;
	department: string;
}

/** 普通用户归属的普通管理员简要信息 */
export interface AdminBriefDTO {
	id: string;
	username: string;
	display_name: string;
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
	/** 管理员负责的工作列表，或普通用户参与的工作列表 */
	projects?: ProjectBriefDTO[];
	/** 管理员负责管理的人员范围列表 */
	managed_members?: MemberBriefDTO[];
	/** 普通用户归属的普通管理员列表（仅超管可见） */
	managed_admins?: AdminBriefDTO[];
	/** 若新增用户时自动关联了系统已有普通用户，则为 true */
	reused?: boolean;
	created_at: string;
	updated_at: string;
}
