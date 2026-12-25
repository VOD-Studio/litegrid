# Changelog

## [0.10.1](https://github.com/VOD-Studio/litegrid/compare/v0.10.0...v0.10.1) (2026-12-25)


### 修复

* 修复用户归属与手机号冲突、统一待办风险口径并支持超管按管理员建人 ([e3dedc8](https://github.com/VOD-Studio/litegrid/commit/e3dedc8b5731743ec25229a9f989e0aa7bf98389))
* 修复用户归属与手机号冲突、统一待办风险口径并支持超管按管理员建人 ([e2d3ee0](https://github.com/VOD-Studio/litegrid/commit/e2d3ee03d89c1ab3d35cff74ee45d1b7c799b2fc))

## [0.10.0](https://github.com/VOD-Studio/litegrid/compare/v0.9.0...v0.10.0) (2026-12-24)


### 新增

* 改为每位管理员专属扫码分享并自动同步新用户、彻底清理已删用户与优化填报页 ([02e8153](https://github.com/VOD-Studio/litegrid/commit/02e8153fc0a225e5080f8ce8ca83e9ed0df28959))
* 改为每位管理员专属扫码分享并自动同步新用户、彻底清理已删用户与优化填报页 ([181e04a](https://github.com/VOD-Studio/litegrid/commit/181e04ae01648a3cf39c7780514ed1d71ba91619))


### 修复

* 修复人员看板查询报错、支持普通管理员管理名下用户并精简侧边栏 ([d8122de](https://github.com/VOD-Studio/litegrid/commit/d8122de5845463d43d3b543974dc6badf8f1872c))
* 修复人员看板查询报错、支持普通管理员管理名下用户并精简侧边栏 ([d0829c3](https://github.com/VOD-Studio/litegrid/commit/d0829c3db688878722aecb4f9598e107924c985d))

## [0.9.0](https://github.com/VOD-Studio/litegrid/compare/v0.8.0...v0.9.0) (2026-12-24)


### 新增

* **api:** add user-centric workspace, member scope RBAC, direct tasks, and member Excel export ([643895d](https://github.com/VOD-Studio/litegrid/commit/643895da144f1cd228d4be86ae3b20ff4c8976f2))
* **web:** redesign admin board around members and simplify member board without sidebar ([a0a5dfc](https://github.com/VOD-Studio/litegrid/commit/a0a5dfc33f639e6e44c65cd49e45f3fa3da74ee3))
* 重构为以人员为核心的管理员总控与个人看板，并移除普通用户侧边栏 ([28d94ad](https://github.com/VOD-Studio/litegrid/commit/28d94ad9cbe0b4048c01cd12c760e9391eb4f8bc))

## [0.8.0](https://github.com/VOD-Studio/litegrid/compare/v0.7.0...v0.8.0) (2026-12-22)


### 新增

* **api:** support assigning tasks by system user_ids and unify work terminology ([8d22faa](https://github.com/VOD-Studio/litegrid/commit/8d22faa497414a22e8607ea50306f1efc3250fd8))
* **web:** add searchable target user combobox and unify work terminology ([80a2377](https://github.com/VOD-Studio/litegrid/commit/80a23773b968ddada0315f5c27d09c7521169ab0))
* 指派任务支持全量用户搜索与新增，并将全站「项目」术语统一替换为「工作」 ([48b050b](https://github.com/VOD-Studio/litegrid/commit/48b050be4caa229e724de548bea7a317bec8b200))

## [0.7.0](https://github.com/VOD-Studio/litegrid/compare/v0.6.1...v0.7.0) (2026-12-22)


### 新增

* **api:** 支持手机号登录、姓名任务双向关联、快捷新增用户与项目创建者删除权限 ([7886265](https://github.com/VOD-Studio/litegrid/commit/78862654e0c5bc8458437c42f3153dcd05754541))
* **web:** 实现三级项目树导航、指派时内嵌新增用户、用户管理去用户名及个人看板升级 ([e3dfd22](https://github.com/VOD-Studio/litegrid/commit/e3dfd222bdc3603e077735d919f726798a864ac5))
* 项目树形导航、手机号登录、姓名任务关联与指派时快捷新增用户 ([37dfb2a](https://github.com/VOD-Studio/litegrid/commit/37dfb2af5d977c859b01cef56fdf89cb7a5c4b86))

## [0.6.1](https://github.com/VOD-Studio/litegrid/compare/v0.6.0...v0.6.1) (2026-12-18)


### 修复

* **api:** 限制仅超级管理员可删除项目 ([70b5fbb](https://github.com/VOD-Studio/litegrid/commit/70b5fbbd2d9c890fae7e0dc743787cd10869d255))
* **deploy:** 禁用 Nginx 对 index.html 与 SPA 路由的浏览器缓存 ([ab9e294](https://github.com/VOD-Studio/litegrid/commit/ab9e29479c8e20933dd261f96881893b50fd80b2))
* **web-admin:** 仅对超级管理员展示删除项目按钮 ([2f23b08](https://github.com/VOD-Studio/litegrid/commit/2f23b086a48c9d999bd16e8af86bc3ddda6efa4d))
* 限制仅超级管理员可删除项目并禁用 Nginx HTML 缓存 ([579ff48](https://github.com/VOD-Studio/litegrid/commit/579ff48ca4b54d9e1561503874374a8f2b505536))

## [0.6.0](https://github.com/VOD-Studio/litegrid/compare/v0.5.0...v0.6.0) (2026-12-18)


### 新增

* **api:** 支持项目层级整改归属、管理员项目分权、批量转派与管理员进度填报 ([e681bcf](https://github.com/VOD-Studio/litegrid/commit/e681bcf9d864ee80225696cffdf4f63c3a93d728))
* project hub rbac redesign ([66085a6](https://github.com/VOD-Studio/litegrid/commit/66085a61ed958037b48d143e84e596624a69cce5))
* **web-admin:** 重组项目中心化管理看板、分权管理、批量指派转派与图标修复 ([9dd78a2](https://github.com/VOD-Studio/litegrid/commit/9dd78a26c271f1f114491443c2a19468c1278042))
* **web-member:** 升级成员端工程风导航、移动端卡片与项目整改在线填报 ([c86762f](https://github.com/VOD-Studio/litegrid/commit/c86762fffa41beadcc3aa6c73bced9da6b335370))
* **web-shared:** 重构为现代极简工程风主题并扩展项目与角色实体定义 ([7d175b8](https://github.com/VOD-Studio/litegrid/commit/7d175b8151fc1a3cbf614b7740b67454a2137048))


### 修复

* **api:** 移除 SetUserProjects 中冗余的 nil 判断以通过 staticcheck ([5de22a6](https://github.com/VOD-Studio/litegrid/commit/5de22a63179cec081a59840e6eec86f3db257e9f))

## [0.5.0](https://github.com/VOD-Studio/litegrid/compare/v0.4.0...v0.5.0) (2026-12-17)


### 新增

* add project task decomposition, gantt board, deadline alerts, member workspace and docs ([02f3ed2](https://github.com/VOD-Studio/litegrid/commit/02f3ed20831be1400b70548abd4510c9f3f96a5f))
* add project task decomposition, gantt board, deadline alerts, member workspace and docs ([aa6d025](https://github.com/VOD-Studio/litegrid/commit/aa6d025d151f94c1a9baee5bfcb3927b938e4f0a))

## [0.4.0](https://github.com/VOD-Studio/litegrid/compare/v0.3.0...v0.4.0) (2026-12-10)


### 新增

* **api-export:** 跨表单全局导出支持责任人与未指派筛选 ([0cb97ff](https://github.com/VOD-Studio/litegrid/commit/0cb97ff65d01793da0eea6d494de963e70191ddc))
* **export:** 按 UED 重构统一导出抽屉并补齐跨表单责任人与未指派筛选 ([17595da](https://github.com/VOD-Studio/litegrid/commit/17595da0931895e2911d96df95734d1acea7a0a1))
* **web-forms:** 按 UED 重构统一导出抽屉并接入工作台与每日进度页 ([22303f2](https://github.com/VOD-Studio/litegrid/commit/22303f28f8295c98673e0c64c203ec6f0981c27b))


### 修复

* **web-shared:** Sheet 改用 width 属性控制宽度避免类名覆盖冲突 ([c5fb29f](https://github.com/VOD-Studio/litegrid/commit/c5fb29f330c552a2d2a02f2d1fd4a746113ef9e4))

## [0.3.0](https://github.com/VOD-Studio/litegrid/compare/v0.2.0...v0.3.0) (2026-12-09)


### 新增

* **api:** 新增整改复核确认与跨表单待复核队列 ([a925a7a](https://github.com/VOD-Studio/litegrid/commit/a925a7a9e50e14b0d09df63dbf2b30f85ba8ec8f))
* **api:** 新增整改期限与超期时效统计 ([5af24d4](https://github.com/VOD-Studio/litegrid/commit/5af24d4dbc8e874467567aa8576aae085ec53c1b))
* **web-admin:** 新增跨表单待复核页 ([4e8e35a](https://github.com/VOD-Studio/litegrid/commit/4e8e35a3a891ca24abffa85a5999cb4974c26484))
* **web-forms:** 工作台支持复核确认、整改期限与延期 ([ce08146](https://github.com/VOD-Studio/litegrid/commit/ce081465db5c500f06b52f6d38854e2ba2516f74))
* **web-form:** 新增复核与期限接口钩子和驳回原因组件 ([fc5dd33](https://github.com/VOD-Studio/litegrid/commit/fc5dd33dd67817aa2bb52d89f82c2b9f47447a20))
* **web-form:** 补充复核与期限字段并新增期限标记 ([d41d1f7](https://github.com/VOD-Studio/litegrid/commit/d41d1f7ede560a71790ad761d887ca36bbbb7e42))
* **web-public:** 整改清单显示整改期限 ([c631b25](https://github.com/VOD-Studio/litegrid/commit/c631b25a9a378da1fb9c5ea42f1cae241c5fc8d0))
* **web-reports:** 每日进度改用范围选择器并新增超期与时效 ([40ad10f](https://github.com/VOD-Studio/litegrid/commit/40ad10fd5de4ad2a82ae749e9ff330203cdc5df3))
* **web-reports:** 每日进度页与图表按 UED 重构并新增导出抽屉 ([0caf205](https://github.com/VOD-Studio/litegrid/commit/0caf20501e22c55d2a8321b7b473bb98ad792706))
* **web-shared:** 完整移植 violet DataTable 组件族与分页 Hook ([e416c0c](https://github.com/VOD-Studio/litegrid/commit/e416c0c710fbcbaa34b6a2bdeb8df30e81912ba6))
* **web-shared:** 换成钴蓝配色与无衬线排版 ([df9289f](https://github.com/VOD-Studio/litegrid/commit/df9289ff8e7063bcf48bdb3550fd5d2a3b8faa21))
* **web-shared:** 新增 violet 风格 DataTable 并固定日期触发器宽度 ([62d45d7](https://github.com/VOD-Studio/litegrid/commit/62d45d7e373e2d5769a4805e7fce32894d79fdb2))
* **web-shared:** 新增列表悬停滑块、滚动区域与日期范围选择器 ([2b91b9a](https://github.com/VOD-Studio/litegrid/commit/2b91b9a6b31512d7537292067fd93c8d0384d3aa))
* **web-shared:** 新增统一的页面与局部加载组件 ([03331c6](https://github.com/VOD-Studio/litegrid/commit/03331c62b8cb3697554a9ee0887d40a2ce2aa79c))
* **web-shared:** 灯箱支持分组与前后对比，图片渐进加载 ([aa55fee](https://github.com/VOD-Studio/litegrid/commit/aa55fee2f256a5e3aaa22d67fdb53065c5543ba7))
* **web:** 灯箱对齐 violet 视觉与动效，重构表单工作台进度与每日进度页 ([c87d46c](https://github.com/VOD-Studio/litegrid/commit/c87d46c7cb5adbef07455e68b2874a7ad6bd4ed6))
* **web:** 页面与列表加载改用进度条和骨架屏 ([254062b](https://github.com/VOD-Studio/litegrid/commit/254062b2646d0c82ae8a2f0c3d611d48c6edaaba))
* 待复核与整改期限，钴蓝配色与统一灯箱加载 ([984c36f](https://github.com/VOD-Studio/litegrid/commit/984c36f39f0bf9e64291ca14edb7ea6c98d8627d))


### 修复

* **web-forms:** 工作台拆分进度与动态页并修复期限异常 ([90757f8](https://github.com/VOD-Studio/litegrid/commit/90757f8672d6cd65b187a18569593e92272b19c0))
* **web-reports:** 增大图表画布高度并默认按完整日期范围展示数据 ([a1fd82c](https://github.com/VOD-Studio/litegrid/commit/a1fd82c766b902390a625e6def8e6301a519a3fd))
* **web-reports:** 统一图表定高对齐设计稿并用 DataTable 重构明细表 ([54aaf8c](https://github.com/VOD-Studio/litegrid/commit/54aaf8cec5fd751b581c514ecf23cd236edc8fce))
* **web-shared:** 分段切换无匹配值时隐藏滑块 ([69fe168](https://github.com/VOD-Studio/litegrid/commit/69fe168916afea233d6d9b6a533bdeb4fc418902))
* **web-shared:** 将悬停滑块与滚动区样式迁入组件层并补齐共享滚动封装 ([f1eaf43](https://github.com/VOD-Studio/litegrid/commit/f1eaf430fcef808ee2853eb57354b88720a3c659))
* **web-shared:** 消除 DataTable 合计行顶部双边框与圆角镂空 ([1049b06](https://github.com/VOD-Studio/litegrid/commit/1049b067933225cf981bc91868cc85df1bbfdb32))
* **web-shared:** 灯箱样式与交互对齐 violet ([a0b83d2](https://github.com/VOD-Studio/litegrid/commit/a0b83d2dd8d7dc5f2b3e2c3cfbfd7d96f2f5aa33))
* **web-shared:** 补齐灯箱开合与切图动效并统一正圆按钮和图标线宽 ([5b0ab71](https://github.com/VOD-Studio/litegrid/commit/5b0ab71f3a6eaf9cc4d208707ce3ea7595909070))
* **web-shared:** 说明提示改用浮层渲染避免被裁切 ([380529d](https://github.com/VOD-Studio/litegrid/commit/380529dfe6617ba9ffdf3e3d7f370683e7704065))
* **web:** 修复工作台滚动失效、统一 ScrollArea 并优化媒体缓存与预取 ([f2b2f80](https://github.com/VOD-Studio/litegrid/commit/f2b2f80540de87251c6c9265b692d9005b44347c))


### 性能优化

* **api-media:** 补齐媒体接口强缓存与长度协商响应头 ([2359ab0](https://github.com/VOD-Studio/litegrid/commit/2359ab0b0a657183181add2394d2447f2d4c31ba))
* **web-forms:** 收窄相邻问题预取范围并接入队列取消 ([de29e55](https://github.com/VOD-Studio/litegrid/commit/de29e5514f4e9abfd0f77457eda1795022ade8f2))
* **web-shared:** 改为前景让路与低优先级串行图片预取 ([31155f2](https://github.com/VOD-Studio/litegrid/commit/31155f28f702fbdad4236ce54ad977ca851c9488))


### 重构

* **web-reports:** 每日进度明细表接入完整版 violet DataTable ([02b5f7a](https://github.com/VOD-Studio/litegrid/commit/02b5f7ace0362f59553f59977e5d6fd8d0452c3e))
* **web:** 全量滚动容器统一接入 ScrollArea 组件 ([86349e9](https://github.com/VOD-Studio/litegrid/commit/86349e9f77091a31b586fb38165231031009a5ce))

## [0.2.0](https://github.com/VOD-Studio/litegrid/compare/v0.1.0...v0.2.0) (2026-12-09)


### 新增

* **api:** 补齐责任人进度占比报表与导出全量修复 ([d075f73](https://github.com/VOD-Studio/litegrid/commit/d075f73f3a96bb3d48796e2708da29d4747fa8b3))
* **web-admin:** 改为无边框侧栏与纸面工作区 ([77226d5](https://github.com/VOD-Studio/litegrid/commit/77226d5b33c25640d1bc4ee9527f48d00066d19b))
* **web-admin:** 账号页与问题编辑弹窗统一新配色 ([09ec972](https://github.com/VOD-Studio/litegrid/commit/09ec9720dff89dbc2ef649c5b24465e552b6278a))
* **web-admin:** 重做表单列表为分组轻量行 ([ade5969](https://github.com/VOD-Studio/litegrid/commit/ade5969543dfc009f5ba06d496e23316c2f5f094))
* **web-auth:** 重做登录页 ([fa9e8b7](https://github.com/VOD-Studio/litegrid/commit/fa9e8b76f4f8ce496adf4cf53a07fc8465ed33c9))
* **web-forms:** 新增逐条指派的添加问题抽屉 ([2a7ea57](https://github.com/VOD-Studio/litegrid/commit/2a7ea57572857ef5aef9445a53545cb80ba527f3))
* **web-forms:** 用一页式表单编辑取代四步向导 ([31dd878](https://github.com/VOD-Studio/litegrid/commit/31dd878e9832dac7e2deb0d569e7b6f3d6656ec4))
* **web-forms:** 重做表单工作台与侧滑复核 ([18a61c8](https://github.com/VOD-Studio/litegrid/commit/18a61c802ddbb7d4d87e182a792ba755d6343ae6))
* **web-public:** 重做分享填报页为逐项提交 ([252cb1b](https://github.com/VOD-Studio/litegrid/commit/252cb1bb46af53555840240e6df61d65fb316716))
* **web-reports:** 升级 Recharts 进度图表工作台与导出交互 ([3a749df](https://github.com/VOD-Studio/litegrid/commit/3a749dffa26e81295a2dd8ddc44cee1c7e1a7cbd))
* **web-reports:** 报表页改用 Claude 色彩与排版式汇总 ([3164f0e](https://github.com/VOD-Studio/litegrid/commit/3164f0edf365853dd1d9e8f821c0d414397aa464))
* **web-shared:** 引入 Claude 色彩主题与基础交互组件 ([5d3f954](https://github.com/VOD-Studio/litegrid/commit/5d3f95447114d24d0956c5d8e12f747c2eea6b37))
* **web-shared:** 引入 recharts 并扩展进度报表类型 ([2564571](https://github.com/VOD-Studio/litegrid/commit/2564571cdeabcfa19fe60d6f73eeb3bc3cc17d32))
* **web-shared:** 统一 HeroUI 按钮卡片与上传格子外形 ([529122a](https://github.com/VOD-Studio/litegrid/commit/529122a524267e5c2fb216f4e799553b4f71ad42))
* **web:** 界面与流程重设计并补齐进度占比报表 ([1fac33b](https://github.com/VOD-Studio/litegrid/commit/1fac33bc69b9d5045999ca0e99f91ae5e7049498))
* **web:** 界面与流程重设计并补齐进度占比报表 ([#22](https://github.com/VOD-Studio/litegrid/issues/22)) ([1fac33b](https://github.com/VOD-Studio/litegrid/commit/1fac33bc69b9d5045999ca0e99f91ae5e7049498))
