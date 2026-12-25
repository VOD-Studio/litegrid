-- 0011_fix_member_phones_and_orphan_tasks.up.sql
-- 1) 为 admins 表新增 created_by 记录创建人，保障普通管理员创建的普通用户归属可追踪；
-- 2) 归一化 admins.phone（去除所有空白字符），去重后保持唯一索引干净；
-- 3) 修正历史普通用户将手机号作为 username 遗留的旧记录，避免修改手机号后旧号码仍占用登录名或触发冲突；
-- 4) 补齐未绑定 user_id 的同名工作成员记录，并清理无任务关联的空占位历史成员。

-- 1) 记录账号创建人
ALTER TABLE admins
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES admins(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_admins_created_by
    ON admins (created_by)
    WHERE created_by IS NOT NULL;

-- 2) 先按去空白后的归一化手机号去重（保留最早创建的账号，其余清空手机号），再写回归一化结果，避免触碰 idx_admins_phone_unique 唯一索引
WITH ranked_phones AS (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY regexp_replace(BTRIM(phone), '\s+', '', 'g')
               ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM admins
    WHERE regexp_replace(BTRIM(phone), '\s+', '', 'g') <> ''
)
UPDATE admins a
SET phone = ''
FROM ranked_phones rp
WHERE a.id = rp.id AND rp.rn > 1;

UPDATE admins
SET phone = regexp_replace(BTRIM(phone), '\s+', '', 'g')
WHERE phone <> regexp_replace(BTRIM(phone), '\s+', '', 'g');

-- 3) 修正历史普通用户 username 为纯手机号样式的记录（改用内部随机前缀 u_<hash>），彻底解除旧手机号对登录名和唯一索引的占用
UPDATE admins
SET username = 'u_' || substr(md5(id::text || ':member_uname'), 1, 12),
    updated_at = NOW()
WHERE role = 'member'
  AND username ~ '^[0-9+\- ]+$';

-- 4) 按姓名自动回填尚未绑定 user_id 的成员记录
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

-- 5) 清理工作任务空间中已无对应系统用户且名下无任何任务的残留空成员占位
DELETE FROM assignees a
USING forms f
WHERE a.form_id = f.id
  AND f.kind = 'project'
  AND a.user_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM issues i WHERE i.assignee_id = a.id
  )
  AND NOT EXISTS (
      SELECT 1 FROM admins u WHERE u.role = 'member' AND BTRIM(u.display_name) = BTRIM(a.name)
  );
