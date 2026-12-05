import { z } from "zod";

/** 创建管理员账号校验规则 */
export const createAccountSchema = z.object({
	username: z.string().trim().min(2, "用户名至少 2 个字符").max(64, "用户名最多 64 字"),
	display_name: z.string().trim().max(64, "展示名最多 64 字"),
	password: z.string().min(6, "密码至少 6 位").max(128),
	role: z.enum(["admin", "super_admin"]),
});

export type CreateAccountValues = z.infer<typeof createAccountSchema>;
