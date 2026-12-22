-- 0008_member_phone_login_and_name_link.up.sql
-- 支持普通用户手机号登录、姓名唯一性辅助索引及历史扫码成员与系统用户按姓名自动关联。

-- 1) 去除手机号首尾空白，并为非空手机号去重后建立唯一索引（保留最早创建的账号）
UPDATE admins
SET phone = BTRIM(phone)
WHERE phone <> BTRIM(phone);

WITH ranked_phones AS (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY phone ORDER BY created_at ASC, id ASC) AS rn
    FROM admins
    WHERE phone <> ''
)
UPDATE admins a
SET phone = ''
FROM ranked_phones rp
WHERE a.id = rp.id AND rp.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_admins_phone_unique
    ON admins (phone)
    WHERE phone <> '';

-- 2) 为按姓名关联扫码任务与登录用户建立辅助索引
CREATE INDEX IF NOT EXISTS idx_assignees_name_trim
    ON assignees (BTRIM(name));

CREATE INDEX IF NOT EXISTS idx_admins_member_display_name_trim
    ON admins (BTRIM(display_name))
    WHERE role = 'member';

-- 3) 将历史尚未绑定 user_id 的项目/表单成员按姓名自动回填绑定到唯一的普通用户账号
WITH unique_members AS (
    SELECT MIN(id::text)::uuid AS user_id,
           BTRIM(display_name) AS norm_name
    FROM admins
    WHERE role = 'member' AND BTRIM(display_name) <> ''
    GROUP BY BTRIM(display_name)
    HAVING COUNT(*) = 1
)
UPDATE assignees a
SET user_id = um.user_id
FROM unique_members um
WHERE a.user_id IS NULL
  AND BTRIM(a.name) = um.norm_name;
