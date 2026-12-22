import { z } from "zod";

/** 管理员登录表单校验规则 */
export const loginSchema = z.object({
	username: z.string().trim().min(1, "请输入手机号或管理员账号"),
	password: z.string().min(1, "请输入密码"),
});

export type LoginFormValues = z.infer<typeof loginSchema>;
