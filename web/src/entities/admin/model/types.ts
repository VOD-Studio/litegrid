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
	created_at: string;
	updated_at: string;
}
