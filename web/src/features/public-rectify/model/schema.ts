import { z } from "zod";

/** 公开分享页口令解锁校验规则 */
export const passcodeSchema = z.object({
	passcode: z.string().trim().min(1, "请输入访问口令"),
});

export type PasscodeFormValues = z.infer<typeof passcodeSchema>;
