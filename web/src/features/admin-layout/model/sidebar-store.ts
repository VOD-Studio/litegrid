import { create } from "zustand";
import { persist } from "zustand/middleware";

interface AdminSidebarState {
	collapsed: boolean;
	toggle: () => void;
	setCollapsed: (collapsed: boolean) => void;
}

/** 管理后台侧栏折叠状态持久化 Store */
export const useAdminSidebarStore = create<AdminSidebarState>()(
	persist(
		(set) => ({
			collapsed: false,
			toggle: () => set((s) => ({ collapsed: !s.collapsed })),
			setCollapsed: (collapsed) => set({ collapsed }),
		}),
		{ name: "litegrid-admin-sidebar" },
	),
);
